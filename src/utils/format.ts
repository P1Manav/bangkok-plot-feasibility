/**
 * Number & delta formatting helpers that normalize -0 / rounding-zero values.
 */

export function normalizeZero(value: number, decimals = 0): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

export function formatNumber(
  value: number,
  decimals = 0,
  locale = 'en-US'
): string {
  const safe = normalizeZero(value, decimals);
  return safe.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatDelta(
  value: number,
  decimals = 0,
  unit = '',
  locale = 'en-US'
): string {
  const safe = normalizeZero(value, decimals);
  const formatted = formatNumber(safe, decimals, locale);
  const sign = safe > 0 ? '+' : '';
  return unit ? `${sign}${formatted} ${unit}` : `${sign}${formatted}`;
}
