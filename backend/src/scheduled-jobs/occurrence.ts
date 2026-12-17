// BullMQ stores the intended cron instant in prevMillis. Only scheduled
// jobs have a repeat key. Ad hoc jobs do not inherit a missed occurrence.
export function missedOccurrence(opts: { repeatJobKey?: string; prevMillis?: number }, now: number, grace: number) {
  return !!opts.repeatJobKey && typeof opts.prevMillis === "number" && now - opts.prevMillis > grace;
}
