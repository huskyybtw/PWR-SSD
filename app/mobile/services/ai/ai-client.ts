import { logAppEvent } from "@/shared/uat/recorder";

/**
 * Single entry point for every AI call in the app (receipts + statements).
 *
 * Talks to an Azure AI Foundry deployment through the OpenAI-compatible
 * Responses API (`POST {endpoint}/responses`) with plain `fetch` and a strict
 * JSON schema. Requests are retried with exponential backoff on 429/5xx,
 * timeouts and unreadable answers; the user only sees an error once all
 * attempts have failed.
 *
 * Configuration (app/mobile/.env, bundled into the client):
 *   EXPO_PUBLIC_AZURE_OPENAI_ENDPOINT    https://<resource>.services.ai.azure.com/openai/v1
 *   EXPO_PUBLIC_AZURE_OPENAI_API_KEY     key of the Foundry resource
 *   EXPO_PUBLIC_AZURE_OPENAI_DEPLOYMENT  deployment name (default gpt-5.4-nano)
 */

export const DEFAULT_DEPLOYMENT = "gpt-5.4-nano";
/** Number of retries after the first attempt (so 1 + MAX_RETRIES requests in total). */
export const MAX_RETRIES = 5;
export const BASE_DELAY_MS = 2000;
export const MAX_DELAY_MS = 30000;
/** A reasoning model reading a multi-page PDF can take a while. */
export const REQUEST_TIMEOUT_MS = 120000;
/** Server asks to wait longer than this → don't retry, tell the user instead. */
export const GIVE_UP_RETRY_AFTER_MS = 5 * 60 * 1000;

export type AiProgress =
  | { stage: "request"; attempt: number; maxAttempts: number }
  | {
      stage: "retry";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      reason: string;
    };

/** A file (receipt photo or statement) plus the instruction for the model. */
export type AiInput = {
  file: { base64: string; mimeType: string; filename?: string };
  prompt: string;
};

/** JSON Schema in the OpenAI "strict" dialect (see `services/transactions`). */
export type JsonSchema = Record<string, unknown>;

export class AiUnavailableError extends Error {
  constructor(
    message: string,
    public readonly attempts: number,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}

/** Non-2xx answer from the service. */
export class AiHttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** From the `retry-after(-ms)` header, when present. */
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "AiHttpError";
  }
}

/** The response could not be turned into the expected JSON. Retryable. */
class AiInvalidResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiInvalidResponseError";
  }
}

class AiTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`No answer within ${Math.round(timeoutMs / 1000)}s.`);
    this.name = "AiTimeoutError";
  }
}

// ---------------------------------------------------------------------------
// Configuration / transport

type FetchFn = typeof fetch;
let fetchImpl: FetchFn | null = null;

/** For tests: replaces `fetch` (pass null to restore). */
export function __setAiFetchForTests(value: FetchFn | null) {
  fetchImpl = value;
}

export function getAiConfig() {
  const endpoint = (process.env.EXPO_PUBLIC_AZURE_OPENAI_ENDPOINT || "")
    .trim()
    .replace(/\/+$/, "");
  const apiKey = (process.env.EXPO_PUBLIC_AZURE_OPENAI_API_KEY || "").trim();
  const deployment =
    (process.env.EXPO_PUBLIC_AZURE_OPENAI_DEPLOYMENT || "").trim() ||
    DEFAULT_DEPLOYMENT;

  if (!fetchImpl && (!endpoint || !apiKey)) {
    throw new AiConfigError(
      "Document analysis is not configured (set EXPO_PUBLIC_AZURE_OPENAI_ENDPOINT and EXPO_PUBLIC_AZURE_OPENAI_API_KEY in app/mobile/.env).",
    );
  }
  return {
    endpoint: endpoint || "https://test.invalid/openai/v1",
    apiKey,
    deployment,
  };
}

/** Builds the Responses API request body (exported for tests). */
export function buildResponsesRequest(
  input: AiInput,
  schema: JsonSchema,
  deployment: string,
) {
  const { base64, mimeType, filename } = input.file;
  const dataUrl = `data:${mimeType};base64,${base64}`;
  const filePart = mimeType.startsWith("image/")
    ? { type: "input_image", image_url: dataUrl, detail: "high" }
    : {
        type: "input_file",
        filename: filename ?? (mimeType === "application/pdf" ? "document.pdf" : "document"),
        file_data: dataUrl,
      };

  return {
    model: deployment,
    input: [
      {
        role: "user",
        content: [filePart, { type: "input_text", text: input.prompt }],
      },
    ],
    text: {
      format: { type: "json_schema", name: "result", strict: true, schema },
    },
    // Reasoning models (gpt-5*, o*): a little reasoning is enough for
    // reading a document and keeps the answer fast.
    ...(/^(gpt-5|o\d)/i.test(deployment) ? { reasoning: { effort: "low" } } : {}),
  };
}

/** Pulls the JSON text out of a Responses API answer. */
export function extractOutputText(body: any): string {
  if (typeof body?.output_text === "string" && body.output_text.trim()) {
    return body.output_text;
  }
  for (const item of body?.output ?? []) {
    if (item?.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part?.type === "output_text" && typeof part.text === "string") {
        return part.text;
      }
      if (part?.type === "refusal") {
        throw new AiInvalidResponseError("The document could not be analyzed.");
      }
    }
  }
  if (body?.status === "incomplete") {
    throw new AiInvalidResponseError(
      `Incomplete response (${body?.incomplete_details?.reason ?? "unknown"}).`,
    );
  }
  return "";
}

function parseRetryAfterMs(headers: Headers | undefined): number | undefined {
  const ms = Number(headers?.get?.("retry-after-ms"));
  if (Number.isFinite(ms) && ms > 0) return ms;
  const s = Number(headers?.get?.("retry-after"));
  if (Number.isFinite(s) && s > 0) return s * 1000;
  return undefined;
}

async function postResponses(
  input: AiInput,
  schema: JsonSchema,
  signal: AbortSignal,
): Promise<unknown> {
  const { endpoint, apiKey, deployment } = getAiConfig();
  const doFetch = fetchImpl ?? fetch;

  const res = await doFetch(`${endpoint}/responses`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(buildResponsesRequest(input, schema, deployment)),
    signal,
  });

  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON body (e.g. gateway error page)
  }

  if (!res.ok) {
    const message = body?.error?.message ?? `HTTP ${res.status}`;
    throw new AiHttpError(message, res.status, parseRetryAfterMs(res.headers));
  }

  const text = extractOutputText(body).trim();
  if (!text) throw new AiInvalidResponseError("Empty response.");
  try {
    return JSON.parse(text);
  } catch {
    throw new AiInvalidResponseError("Invalid response.");
  }
}

// ---------------------------------------------------------------------------
// Retry

function getStatus(error: any): number | undefined {
  if (typeof error?.status === "number") return error.status;
  if (typeof error?.code === "number") return error.code;
  return undefined;
}

function getRetryAfterMs(error: unknown): number | undefined {
  return error instanceof AiHttpError ? error.retryAfterMs : undefined;
}

/** A 429 whose retry-after is so long that retrying makes no sense. */
export function isLongRateLimit(error: unknown): boolean {
  const wait = getRetryAfterMs(error);
  return getStatus(error) === 429 && wait !== undefined && wait > GIVE_UP_RETRY_AFTER_MS;
}

export function isRetryableError(error: unknown): boolean {
  if (isLongRateLimit(error)) return false;
  if (error instanceof AiInvalidResponseError) return true;
  if (error instanceof AiTimeoutError) return true;
  if (error instanceof AiConfigError) return false;

  const status = getStatus(error);
  if (status !== undefined) {
    return status === 408 || status === 429 || status >= 500;
  }

  const message = String((error as any)?.message ?? error).toLowerCase();
  return [
    "network",
    "fetch",
    "timeout",
    "timed out",
    "socket",
    "econnreset",
  ].some((needle) => message.includes(needle));
}

export function computeBackoffMs(retryNumber: number, error?: unknown): number {
  const serverDelay = error ? getRetryAfterMs(error) : undefined;
  if (serverDelay !== undefined) return Math.min(serverDelay, MAX_DELAY_MS);
  const exponential = BASE_DELAY_MS * 2 ** (retryNumber - 1);
  const jitter = Math.random() * 500;
  return Math.min(exponential + jitter, MAX_DELAY_MS);
}

function describeError(error: unknown): string {
  const status = getStatus(error);
  if (status === 503) return "Service is busy (503)";
  if (status === 429) return "Too many requests (429)";
  if (status !== undefined) return `Server error ${status}`;
  if (error instanceof AiTimeoutError) return "Request timed out";
  if (error instanceof AiInvalidResponseError) return "Unreadable response";
  return (error as any)?.message ?? "Unknown error";
}

/** Clear messages for errors that retrying cannot fix. */
function friendlyFatalError(error: unknown, attempt: number): Error | undefined {
  const status = getStatus(error);
  if (status === 401 || status === 403) {
    return new AiConfigError(
      "Document analysis is not authorized – check EXPO_PUBLIC_AZURE_OPENAI_API_KEY in app/mobile/.env.",
    );
  }
  if (status === 404) {
    return new AiConfigError(
      "Document analysis service not found – check EXPO_PUBLIC_AZURE_OPENAI_ENDPOINT and EXPO_PUBLIC_AZURE_OPENAI_DEPLOYMENT in app/mobile/.env.",
    );
  }
  if (isLongRateLimit(error)) {
    const minutes = Math.ceil((getRetryAfterMs(error) ?? 0) / 60000);
    return new AiUnavailableError(
      `The limit of document analyses has been reached. Please try again in about ${minutes} min.`,
      attempt,
      error,
    );
  }
  return undefined;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new AiTimeoutError(timeoutMs));
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Generic retry helper. Retries `fn` up to MAX_RETRIES times on retryable errors.
 */
export async function withAiRetry<T>(
  fn: (signal: AbortSignal, attempt: number) => Promise<T>,
  options: {
    onProgress?: (progress: AiProgress) => void;
    maxRetries?: number;
    /** Fixed timeout, or a per-attempt timeout. */
    timeoutMs?: number | ((attempt: number) => number);
  } = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? MAX_RETRIES;
  const maxAttempts = maxRetries + 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    options.onProgress?.({ stage: "request", attempt, maxAttempts });
    try {
      const timeoutMs =
        typeof options.timeoutMs === "function"
          ? options.timeoutMs(attempt)
          : (options.timeoutMs ?? REQUEST_TIMEOUT_MS);
      return await withTimeout((signal) => fn(signal, attempt), timeoutMs);
    } catch (error) {
      lastError = error;
      const fatal = friendlyFatalError(error, attempt);
      if (fatal) {
        logAppEvent("ai_error", { attempt, reason: fatal.message });
        throw fatal;
      }
      if (!isRetryableError(error)) {
        throw error;
      }
      if (attempt === maxAttempts) break;

      const delayMs = computeBackoffMs(attempt, error);
      console.warn(
        `[ai] attempt ${attempt}/${maxAttempts} failed: ${describeError(error)}. Retrying in ${Math.round(delayMs)}ms`,
      );
      logAppEvent("ai_retry", {
        attempt,
        maxAttempts,
        delayMs: Math.round(delayMs),
        reason: describeError(error),
      });
      options.onProgress?.({
        stage: "retry",
        attempt,
        maxAttempts,
        delayMs,
        reason: describeError(error),
      });
      await sleep(delayMs);
    }
  }

  throw new AiUnavailableError(
    `${describeError(lastError)}. Tried ${maxAttempts} times — please try again in a minute.`,
    maxAttempts,
    lastError,
  );
}

/**
 * Sends a file + prompt and returns the JSON object matching `schema`.
 * Empty / unparsable responses are treated as retryable failures.
 */
export async function generateJsonWithRetry<T>({
  input,
  schema,
  onProgress,
}: {
  input: AiInput;
  schema: JsonSchema;
  onProgress?: (progress: AiProgress) => void;
}): Promise<T> {
  getAiConfig(); // fail fast (no retries) when not configured
  return withAiRetry(
    (signal) => postResponses(input, schema, signal) as Promise<T>,
    { onProgress },
  );
}

export function formatAiProgress(progress: AiProgress): string {
  if (progress.stage === "request") {
    return progress.attempt === 1
      ? "Analyzing…"
      : `Retrying (${progress.attempt - 1}/${progress.maxAttempts - 1})…`;
  }
  return `${progress.reason}. Retrying in ${Math.ceil(progress.delayMs / 1000)}s (${progress.attempt}/${progress.maxAttempts - 1})…`;
}
