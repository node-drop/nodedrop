import { expect, test } from "bun:test";
import { defaultRepeatStrategy } from "bullmq";
import { missedOccurrence } from "./occurrence";

test("late cron work is skipped outside the grace window, ad hoc work is unaffected", () => {
  const job = { repeatJobKey: "timer", prevMillis: 1000 };
  expect(missedOccurrence(job, 301000, 300000)).toBe(false);
  expect(missedOccurrence(job, 301001, 300000)).toBe(true);
  expect(missedOccurrence({prevMillis: 1000}, 301001, 300000)).toBe(false);
});

test("Amsterdam 02:30 shifts over the spring gap and occurs only once in the autumn fold", async () => {
  const next = async (instant: string) => {
    const ms = await defaultRepeatStrategy(Date.parse(instant), {pattern:"30 2 * * *", tz:"Europe/Amsterdam"});
    return new Date(ms!).toISOString();
  };
  expect(await next("2026-03-28T02:00:00Z")).toBe("2026-03-29T01:30:00.000Z");
  const fold = await next("2026-10-24T01:00:00Z");
  expect(fold).toBe("2026-10-25T00:30:00.000Z");
  expect(await next(fold)).toBe("2026-10-26T01:30:00.000Z");
});
