import { isAddress, parseUnits, type Address } from 'viem';
import { MAX_AMOUNT_UNITS } from './totals';

export const DECIMALS = 6;

/** 1234500000 -> "1,234.50". More digits only when the amount has them. */
export function money(units: bigint): string {
  const s = units.toString().padStart(DECIMALS + 1, '0');
  const whole = s.slice(0, -DECIMALS).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${whole}.${s.slice(-DECIMALS).replace(/0{1,4}$/, '')}`;
}

/** What someone typed as an amount, or null when it is not one. */
export function amount(text: string): bigint | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,6})?$/.test(t)) return null;
  const v = parseUnits(t, DECIMALS);
  return v <= MAX_AMOUNT_UNITS ? v : null;
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const address = (text: string): Address | null => (isAddress(text.trim(), { strict: false }) ? (text.trim() as Address) : null);

const opts = (o: Intl.DateTimeFormatOptions, utc: boolean) => new Intl.DateTimeFormat('en-GB', { ...o, ...(utc ? { timeZone: 'UTC' } : {}) });
export const day = (t: number, utc = false) => opts({ day: 'numeric', month: 'long', year: 'numeric' }, utc).format(t * 1000);
export const clock = (t: number) => opts({ hour: '2-digit', minute: '2-digit', second: '2-digit' }, false).format(t * 1000);
export const moment = (t: number, utc = false) => opts({ day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }, utc).format(t * 1000);

/** Names a person gave to addresses. They stay in this browser. */
const KEY = 'q2p.names';
let names: Record<string, string> | undefined;
function all(): Record<string, string> {
  if (!names) {
    try {
      names = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
    } catch {
      names = {};
    }
  }
  return names;
}
export const nameOf = (a: string): string | undefined => all()[a.toLowerCase()];
export function remember(a: string, name: string) {
  if (!name.trim()) return;
  all()[a.toLowerCase()] = name.trim();
  try {
    localStorage.setItem(KEY, JSON.stringify(all()));
  } catch {
    /* private window: the name lasts as long as the page */
  }
}
