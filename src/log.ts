/** Writes one line per event for journald. Never include names, emails, IDs, codes or tokens. */
export function logEvent(
  event: string,
  details: { app?: unknown; error?: string; limit?: string } = {},
): void {
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...details }));
}
