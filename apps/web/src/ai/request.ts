/** One deadline covers both response headers and the complete response body. */
export const MODEL_REQUEST_TIMEOUT_MS = 120_000;

export class RequestTimeoutError extends Error {
  constructor() {
    super("模型请求超时，请稍后重试。");
    this.name = "RequestTimeoutError";
  }
}

export async function fetchTextWithin(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ response: Response; text: string }> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError("timeoutMs must be a positive timer duration");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return { response, text };
  } catch (error) {
    if (controller.signal.aborted) throw new RequestTimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
