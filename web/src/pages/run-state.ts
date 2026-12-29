import type { Answer, Order, Run } from '../chain/reads';

/** A cancelled or absent selection must never be used as a write argument. */
export function liveSelection(orders: readonly Order[], selected: string): string {
  const live = orders.filter((o) => !o.cancelled);
  return live.some((o) => String(o.id) === selected) ? selected : String(live[0]?.id ?? '');
}

export function mayAsk(run: Run, account: string | undefined, now: number): boolean {
  if (!account) return false;
  const me = account.toLowerCase();
  return run.payer.toLowerCase() === me || (now >= run.dueAt && run.orders.some((o) => !o.cancelled && o.payee.toLowerCase() === me));
}

export function publicAnswerLabel(settled: boolean, answer: Pick<Answer, 'published' | 'paidInFull'> | null): string {
  if (settled || (answer?.published && answer.paidInFull)) return 'Yes';
  if (answer?.published) return 'No (published)';
  return answer ? 'Asked, not published' : 'Not asked yet';
}
