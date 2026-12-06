/** Formatting helpers for scores, prices, counts, and display names. */

export function formatAverage(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return Number(value).toFixed(1);
}

export function formatPrice(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "";
  return `$${(Number(cents) / 100).toFixed(2)}`;
}

export function formatPriceRange(
  minCents: number | null | undefined,
  maxCents: number | null | undefined,
): string | null {
  if (minCents == null || maxCents == null) return null;
  if (minCents === maxCents) return formatPrice(minCents);
  return `${formatPrice(minCents)}–${formatPrice(maxCents)}`;
}

export function formatPriceChange(firstCents: number, latestCents: number): string | null {
  if (!Number.isFinite(firstCents) || !Number.isFinite(latestCents) || firstCents <= 0) return null;
  const diff = latestCents - firstCents;
  if (diff === 0) return "no change";
  const sign = diff > 0 ? "+" : "−";
  const pct = Math.round((Math.abs(diff) / firstCents) * 100);
  return `${sign}${formatPrice(Math.abs(diff))} (${sign}${pct}%)`;
}

export function scoreChipClass(score: number): string {
  if (score >= 8.5) return "bg-emerald-100 text-emerald-950 border border-emerald-200";
  if (score >= 7.0) return "bg-amber-100 text-amber-950 border border-amber-200";
  if (score >= 5.0) return "bg-orange-100 text-orange-950 border border-orange-200";
  return "bg-rose-100 text-rose-950 border border-rose-200";
}

export function displayName(name: string | null | undefined): string {
  const trimmed = name?.trim();
  return trimmed || "Anonymous";
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
