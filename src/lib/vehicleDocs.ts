/** Vehicle paperwork: the types we track, which vehicle column each keeps up to date, and how to show an expiry. */

export const DOC_TYPES = [
  { key: 'RC', label: 'Registration Certificate (RC)', field: 'rc_expiry' },
  { key: 'Insurance', label: 'Insurance', field: 'insurance_expiry' },
  { key: 'PUC', label: 'Pollution (PUC)', field: 'puc_expiry' },
  { key: 'FC', label: 'Fitness Certificate (FC)', field: 'fitness_expiry' },
  { key: 'Road Tax', label: 'Road Tax Receipt', field: 'road_tax_expiry' },
  { key: 'Permit', label: 'Permit', field: null },
  { key: 'Other', label: 'Other', field: null },
] as const;
export type DocKey = (typeof DOC_TYPES)[number]['key'];
export const DOC_KEYS = DOC_TYPES.map((d) => d.key) as unknown as [DocKey, ...DocKey[]];
export const docLabel = (k: string) => DOC_TYPES.find((d) => d.key === k)?.label ?? k;
export type ExpiryField = 'rc_expiry' | 'insurance_expiry' | 'puc_expiry' | 'fitness_expiry' | 'road_tax_expiry';

export const SERVICE_TYPES = ['Regular service', 'Oil change', 'Repair', 'Tyres', 'Battery', 'Brakes', 'Body / paint', 'Other'] as const;

const DAY = 86_400_000;
/** Whole days from today (India time) to `d`; negative when past. */
export function daysUntil(d: Date, now = new Date()) {
  const ist = (x: Date) => new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(x) + 'T00:00:00Z').getTime();
  return Math.round((ist(d) - ist(now)) / DAY);
}

/** Yellow window: a paper expiring within this many days is flagged yellow; once expired it turns red. */
export const ALERT_DAYS = 15;

/** Always in days: "142 days left", "Expires today", "Expired 20 days ago". Colour (see expiryTone) shows urgency. */
export function countdown(d: Date, now = new Date()) {
  const days = daysUntil(d, now);
  if (days === 0) return 'Expires today';
  const n = Math.abs(days).toLocaleString('en-IN'), unit = Math.abs(days) === 1 ? 'day' : 'days';
  return days > 0 ? `${n} ${unit} left` : `Expired ${n} ${unit} ago`;
}

export type ExpiryStatus = 'Valid' | 'Expiring' | 'Expired' | 'No expiry';
export function expiryStatus(d: Date | null | undefined, now = new Date()): ExpiryStatus {
  if (!d) return 'No expiry';
  const days = daysUntil(d, now);
  return days < 0 ? 'Expired' : days <= ALERT_DAYS ? 'Expiring' : 'Valid';
}

export const expiryTone: Record<ExpiryStatus, string> = {
  Valid: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  Expiring: 'text-amber-800 bg-amber-50 border-amber-300',
  Expired: 'text-rose-700 bg-rose-50 border-rose-200',
  'No expiry': 'text-slate-500 bg-slate-50 border-slate-200',
};
