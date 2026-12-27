/** The unit range used by each stored amount and by the contract's shared totals. */
export const MAX_AMOUNT_UNITS = (1n << 64n) - 1n;

export type AmountCell = { kind: 'open'; value: bigint } | { kind: 'sealed' } | { kind: 'hidden' };
export type AmountTotal = { lineSum: AmountCell; shared: AmountCell; exceedsLimit: boolean };

/** Sum of visible stored line values, alongside the total the contract can share. */
export function sumAmounts(values: readonly bigint[]) {
  const lineSum = values.reduce((sum, value) => sum + value, 0n);
  return { lineSum, shared: lineSum > MAX_AMOUNT_UNITS ? MAX_AMOUNT_UNITS : lineSum, exceedsLimit: lineSum > MAX_AMOUNT_UNITS };
}

/** A partial set of opened lines is not a total. Keep its visibility unchanged. */
export function sumVisibleAmounts(cells: readonly AmountCell[]): AmountTotal {
  if (cells.some((cell) => cell.kind === 'hidden')) return { lineSum: { kind: 'hidden' }, shared: { kind: 'hidden' }, exceedsLimit: false };
  if (cells.some((cell) => cell.kind === 'sealed')) return { lineSum: { kind: 'sealed' }, shared: { kind: 'sealed' }, exceedsLimit: false };
  const total = sumAmounts(cells.map((cell) => (cell as { kind: 'open'; value: bigint }).value));
  return { lineSum: { kind: 'open', value: total.lineSum }, shared: { kind: 'open', value: total.shared }, exceedsLimit: total.exceedsLimit };
}

/** Sharing totals excludes cancelled lines; the payer's copy uses the same set. */
export function runTotals(lines: readonly { cancelled: boolean; quoted: AmountCell; paid: AmountCell }[]) {
  const live = lines.filter((line) => !line.cancelled);
  return { quoted: sumVisibleAmounts(live.map((line) => line.quoted)), paid: sumVisibleAmounts(live.map((line) => line.paid)) };
}

/** New runs must fit one shared total. This only validates locally entered amounts. */
export function checkNewRunAmounts(values: readonly (bigint | null)[]) {
  const valid = values.filter((value): value is bigint => value !== null && value > 0n && value <= MAX_AMOUNT_UNITS);
  const total = sumAmounts(valid);
  const reason = values.length === 0 ? 'empty' : valid.length !== values.length ? 'invalid-amount' : total.exceedsLimit ? 'total-limit' : null;
  return { ...total, reason };
}

/** Recheck immediately before encryption, including callers outside the form. */
export function requireNewRunAmounts(values: readonly bigint[]): void {
  const { reason } = checkNewRunAmounts(values);
  if (reason === 'total-limit') throw new Error('The run total exceeds the supported limit. Reduce the amounts or split them into separate runs.');
  if (reason) throw new Error('Enter at least one positive amount within the supported range.');
}
