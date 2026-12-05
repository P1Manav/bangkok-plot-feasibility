import type { QuoteMatchTier, VerificationStatus } from '../engine';

export function formatStatusLabel(status: VerificationStatus, matchTier?: QuoteMatchTier): string {
  if (status === 'verified') {
    return matchTier === 'lenient' ? 'verified (lenient match)' : 'verified';
  }
  return status;
}

export function getStatusTooltip(
  status: VerificationStatus,
  matchTier?: QuoteMatchTier,
  note?: string
): string {
  if (status === 'verified') {
    return matchTier === 'lenient'
      ? 'Matched primary Thai wording with lenient tone-mark normalization (Tier 2).'
      : 'Verified strictly against primary Thai clause quote and value (Tier 1).';
  }
  if (status === 'assumption') {
    return note ?? 'Engineering or market practice input (not law).';
  }
  return note ?? 'Unsettled legal question or statutory silence — requires architect/BMA review.';
}
