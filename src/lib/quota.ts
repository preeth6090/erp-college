import 'server-only';
import { unstable_cache, updateTag } from 'next/cache';
import { db } from './db';
import { getLicense, LIMIT_KEYS, type LimitKey } from './license';
import { UserError } from './errors';

/** What each allowance covers, and the notification-log channel its messages are recorded under. */
export const BUCKETS: Record<LimitKey, { label: string; short: string; channel: string }> = {
  email_campaign: { label: 'Campaign emails', short: 'Campaign', channel: 'Email' },
  email_alert: { label: 'Alert emails (morning digest)', short: 'Alerts', channel: 'Email (alert)' },
  email_account: { label: 'Password / account emails', short: 'Account mail', channel: 'Email (account)' },
  whatsapp: { label: 'WhatsApp messages', short: 'WhatsApp', channel: 'WhatsApp' },
};

const monthStartIst = (now = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(now);
  const v = Object.fromEntries(p.map((x) => [x.type, x.value]));
  return new Date(`${v.year}-${v.month}-01T00:00:00+05:30`);
};

/** One grouped count per call, cached for 5 minutes so the header icons cost almost nothing. */
const usedThisMonth = unstable_cache(
  async (): Promise<Record<string, number>> => {
    const rows = await db.notificationLog.groupBy({ by: ['channel'], where: { sent_at: { gte: monthStartIst() } }, _count: { _all: true } });
    return Object.fromEntries(rows.map((r) => [r.channel, r._count._all]));
  },
  ['quota-used'],
  { revalidate: 300, tags: ['quota'] },
);

export type QuotaLine = { key: LimitKey; label: string; short: string; used: number; limit: number | null; left: number | null };

/** Days in the current month (India time) + 5: enough for one morning digest a day plus a few tests. */
export function defaultAlertLimit(now = new Date()) {
  const start = monthStartIst(now);
  const next = new Date(start); next.setUTCMonth(next.getUTCMonth() + 1);
  return Math.round((next.getTime() - start.getTime()) / 86_400_000) + 5;
}

export async function quotaStatus(): Promise<QuotaLine[]> {
  const [license, used] = await Promise.all([getLicense(), usedThisMonth()]);
  return LIMIT_KEYS.map((key) => {
    const b = BUCKETS[key], u = used[b.channel] ?? 0;
    // alert emails default to one digest a day (+5) unless the owner sets a number
    const limit = key === 'email_alert' && license.limits[key] == null ? defaultAlertLimit() : license.limits[key];
    return { key, label: b.label, short: b.short, used: u, limit, left: limit == null ? null : Math.max(0, limit - u) };
  });
}

/** How many of `wanted` messages may go out now. Throws when the allowance is used up. */
export async function allowance(key: LimitKey, wanted: number): Promise<number> {
  const line = (await quotaStatus()).find((q) => q.key === key)!;
  if (line.left == null) return wanted;
  if (line.left <= 0) throw new UserError(`This month's ${line.label.toLowerCase()} limit (${line.limit}) is used up. Ask the software owner to raise it.`);
  return Math.min(wanted, line.left);
}

/** Call after logging sends so the icons update straight away. */
export function quotaChanged() { updateTag('quota'); }
