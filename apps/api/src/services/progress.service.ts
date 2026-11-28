import type { ProgressCounts, ValueStatus } from '@docproof/shared';

export function computeProgressCounts(
  values: Array<{ status: ValueStatus }>,
): ProgressCounts {
  const counts: ProgressCounts = {
    pending: 0,
    approved: 0,
    corrected: 0,
    carried_over: 0,
    total: values.length,
  };

  for (const item of values) {
    counts[item.status] += 1;
  }

  return counts;
}
