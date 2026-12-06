/**
 * Calendar dates in San Francisco's timezone (`America/Los_Angeles`).
 *
 * Keeps evening Bay Area boba visits from rolling over to tomorrow's UTC date.
 */

const APP_TIME_ZONE = "America/Los_Angeles";

const ymdFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const displayFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function todayInAppZone(now = new Date()): string {
  return ymdFormatter.format(now);
}

/** Allow one day of slack for travelers in ahead-of-PT timezones. */
export function maxAllowedVisitedAt(now = new Date()): string {
  return todayInAppZone(new Date(now.getTime() + 24 * 60 * 60 * 1000));
}

export function dateInputMax(now = new Date()): string {
  return todayInAppZone(now);
}

export function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function formatDate(ymd: string): string {
  if (!isValidYmd(ymd)) return ymd;
  const [y, m, d] = ymd.split("-").map(Number);
  return displayFormatter.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatTimestamp(ts: string): string {
  const normalized = ts.includes("T") ? ts : `${ts.replace(" ", "T")}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return ts;
  return displayFormatter.format(parsed);
}
