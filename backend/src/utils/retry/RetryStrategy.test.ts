import { test, expect } from "bun:test";
import { HttpExecutionErrorFactory } from "../errors/HttpExecutionError";
import { RetryHandler } from "./RetryStrategy";
import { bounded, DeadlineError } from "../../services/execution/Limits";

for (const [method, status, attempts, after] of [
  ["GET", 429, 4, "0"], ["HEAD", 503, 4, ""], ["POST", 503, 1, ""], ["PATCH", 429, 1, ""],
  ["GET", 401, 1, ""], ["GET", 429, 1, "100"], ["GET", 503, 1, new Date(Date.now()+90000).toUTCString()],
] as const) {
  test(method + " " + status + " attempts " + attempts + " retry-after " + after, async () => {
    const url = "https://example.invalid/";
    const error = HttpExecutionErrorFactory.createFromError(new Error("provider"), url, method,
      new Response("", { status, headers: { "Retry-After": after } }));
    expect(HttpExecutionErrorFactory.createFromError(error, url, method)).toBe(error);
    let count = 0;
    await expect(RetryHandler.executeWithRetry(async () => { count++; throw error; },
      { maxRetries: 99, retryDelay: 1, maxRetryDelay: 5 }, { url, method })).rejects.toBe(error);
    expect(count).toBe(attempts);
  });
}

test("deadline interrupts retry backoff without another provider call", async () => {
  let count = 0;
  await expect(bounded(signal => RetryHandler.executeWithRetry(async () => {
    count++;
    throw HttpExecutionErrorFactory.createFromError(Object.assign(new Error(), {code:"ECONNRESET"}), "", "GET");
  }, { retryDelay: 500 }, { url: "", method: "GET", signal }), 20)).rejects.toBeInstanceOf(DeadlineError);
  expect(count).toBe(1);
  await expect(bounded(async () => ++count, 0)).rejects.toBeInstanceOf(DeadlineError);
  expect(count).toBe(1);
});
