/**
 * The API's own words for a failed request. class-validator answers with a
 * LIST of messages and everything else with one string; a list used to reach
 * the toast as "a,b".
 */
export function apiMessage(err: unknown, fallback: string): string {
  const message = (err as { error?: { message?: unknown } } | null)?.error?.message;
  if (Array.isArray(message)) return message.join(' ') || fallback;
  return typeof message === 'string' && message ? message : fallback;
}
