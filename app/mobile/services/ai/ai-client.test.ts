import {
  __setAiFetchForTests,
  AiConfigError,
  AiUnavailableError,
  buildResponsesRequest,
  generateJsonWithRetry,
  isRetryableError,
  MAX_RETRIES,
  withAiRetry,
} from "./ai-client";
import { errorResponse, okResponse, requestBody } from "./test-helpers";

const apiError = (status: number, message = `status ${status}`) =>
  Object.assign(new Error(message), { status });

const schema = { type: "object", properties: {}, required: [], additionalProperties: false };
const input = { file: { base64: "QUJD", mimeType: "image/jpeg" }, prompt: "read it" };

describe("AI client", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock = jest.fn();
    __setAiFetchForTests(fetchMock as any);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    __setAiFetchForTests(null);
  });

  /** Runs the promise while flushing all backoff timers. */
  async function run<T>(promise: Promise<T>): Promise<T> {
    let settled = false;
    promise.then(
      () => (settled = true),
      () => (settled = true),
    );
    while (!settled) {
      await jest.runOnlyPendingTimersAsync();
    }
    return promise;
  }

  it("sends an image as input_image with a strict JSON schema", async () => {
    fetchMock.mockResolvedValue(okResponse({ ok: true }));

    await expect(run(generateJsonWithRetry({ input, schema }))).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/responses$/);
    expect(init.method).toBe("POST");
    const body = requestBody(fetchMock);
    expect(body.input[0].content[0]).toEqual({
      type: "input_image",
      image_url: "data:image/jpeg;base64,QUJD",
      detail: "high",
    });
    expect(body.input[0].content[1]).toEqual({ type: "input_text", text: "read it" });
    expect(body.text.format).toMatchObject({ type: "json_schema", strict: true, schema });
  });

  it("sends a PDF as input_file", () => {
    const body = buildResponsesRequest(
      { file: { base64: "UERG", mimeType: "application/pdf", filename: "s.pdf" }, prompt: "p" },
      schema,
      "gpt-5.4-nano",
    );
    expect(body.input[0].content[0]).toEqual({
      type: "input_file",
      filename: "s.pdf",
      file_data: "data:application/pdf;base64,UERG",
    });
    expect(body.model).toBe("gpt-5.4-nano");
    expect(body.reasoning).toEqual({ effort: "low" });
    expect(buildResponsesRequest(input, schema, "gpt-4.1-mini").reasoning).toBeUndefined();
  });

  it("retries 503 and succeeds", async () => {
    fetchMock
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(okResponse({ ok: true }));

    const progress = jest.fn();
    const result = await run(
      generateJsonWithRetry<{ ok: boolean }>({ input, schema, onProgress: progress }),
    );

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ stage: "retry", attempt: 1 }));
  });

  it(`gives up after ${MAX_RETRIES} retries and throws a friendly error`, async () => {
    fetchMock.mockResolvedValue(errorResponse(503));

    const promise = generateJsonWithRetry({ input, schema });
    await expect(run(promise)).rejects.toBeInstanceOf(AiUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(MAX_RETRIES + 1);
    await expect(promise).rejects.toThrow(/busy/i);
  });

  it("does not retry a long rate limit and says when to come back", async () => {
    fetchMock.mockResolvedValue(errorResponse(429, "quota", { "retry-after": "3600" }));

    const promise = generateJsonWithRetry({ input, schema });
    await expect(run(promise)).rejects.toBeInstanceOf(AiUnavailableError);
    await expect(promise).rejects.toThrow(/about 60 min/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry a wrong key or deployment", async () => {
    fetchMock.mockResolvedValue(errorResponse(401, "Access denied"));
    await expect(run(generateJsonWithRetry({ input, schema }))).rejects.toThrow(/API_KEY/);

    fetchMock.mockReset().mockResolvedValue(errorResponse(404, "DeploymentNotFound"));
    await expect(run(generateJsonWithRetry({ input, schema }))).rejects.toBeInstanceOf(
      AiConfigError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry a 400 bad request", async () => {
    fetchMock.mockResolvedValue(errorResponse(400, "invalid argument"));

    await expect(run(generateJsonWithRetry({ input, schema }))).rejects.toThrow(
      "invalid argument",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries an invalid JSON response", async () => {
    fetchMock
      .mockResolvedValueOnce(okResponse("not json"))
      .mockResolvedValueOnce(okResponse({ a: 1 }));

    await expect(run(generateJsonWithRetry({ input, schema }))).resolves.toEqual({ a: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("times out a hanging request and retries it", async () => {
    let calls = 0;
    const fn = jest.fn(() => {
      calls++;
      return calls === 1 ? new Promise<string>(() => {}) : Promise.resolve("done");
    });

    await expect(run(withAiRetry(fn, { timeoutMs: 1000 }))).resolves.toBe("done");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("classifies errors", () => {
    expect(isRetryableError(apiError(503))).toBe(true);
    expect(isRetryableError(apiError(429))).toBe(true);
    expect(isRetryableError(apiError(500))).toBe(true);
    expect(isRetryableError(apiError(401))).toBe(false);
    expect(isRetryableError(new Error("Network request failed"))).toBe(true);
    expect(isRetryableError(new Error("something else"))).toBe(false);
  });
});
