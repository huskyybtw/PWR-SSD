/** Test helpers: fake `fetch` answers in the Azure / OpenAI Responses API shape. */

export function okResponse(json: unknown | string) {
  const text = typeof json === "string" ? json : JSON.stringify(json);
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({
      status: "completed",
      output: [
        { type: "reasoning", summary: [] },
        { type: "message", content: [{ type: "output_text", text }] },
      ],
    }),
  };
}

export function errorResponse(
  status: number,
  message = `status ${status}`,
  headers: Record<string, string> = {},
) {
  return {
    ok: false,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => ({ error: { code: String(status), message } }),
  };
}

/** Parsed JSON body of the n-th call of a mocked fetch. */
export function requestBody(fetchMock: jest.Mock, call = 0) {
  return JSON.parse(fetchMock.mock.calls[call][1].body);
}
