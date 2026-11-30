import 'server-only';
import { db } from './db';
import { getLicense, licenseProblem } from './license';
import { renderDigestPdf, type FollowRow } from './digestPdf';
import { LEAD_STAGES } from './leadStages';
import { allowance } from './quota';

/**
 * The morning digest: ONE email listing everything new in Enquiry & CRM since the last one
 * (website leads first) plus follow-ups due. Sent through Resend.
 */
const K = { enabled: 'digest.enabled', recipients: 'digest.recipients', last: 'digest.last_sent', time: 'digest.time' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ist = (d: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...opts }).format(d);

export type DigestConfig = { enabled: boolean; recipients: string[]; last_sent: Date | null; time: string };

export async function getDigestConfig(): Promise<DigestConfig> {
  const rows = await db.systemSetting.findMany({ where: { key: { in: Object.values(K) } } });
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value ?? '']));
  const last = m[K.last] ? new Date(m[K.last]) : null;
  return {
    enabled: m[K.enabled] === '1',
    recipients: (m[K.recipients] ?? '').split(/[,\s;]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)),
    last_sent: last && !isNaN(last.getTime()) ? last : null,
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(m[K.time] ?? '') ? m[K.time] : '07:00',
  };
}

export async function setDigestSetting(key: 'enabled' | 'recipients' | 'last' | 'time', value: string) {
  await db.systemSetting.upsert({ where: { key: K[key] }, update: { value }, create: { key: K[key], group_name: 'digest', value } });
}

type Lead = { enquiry_no: string; student_name: string; phone: string; email: string | null; source: string; campaign_name: string | null; notes: string | null; created_at: Date; course: { code: string } | null };

export async function buildDigest(since: Date, now = new Date()) {
  const inst = (await getLicense()).institution_name || 'VidyaOS';
  const leads: Lead[] = await db.admissionEnquiry.findMany({ where: { created_at: { gt: since, lte: now } }, include: { course: { select: { code: true } } }, orderBy: { created_at: 'asc' }, take: 500 });
  const endOfToday = new Date(`${ist(now, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-')}T23:59:59+05:30`);
  const due = await db.admissionEnquiry.findMany({
    where: { next_followup_date: { lte: endOfToday }, status: { in: ['New', 'Follow-up'] } },
    include: { course: { select: { code: true } }, counsellor: { select: { name: true, phone: true } }, enquiryFollowups: { orderBy: { followup_at: 'desc' }, take: 1, select: { notes: true } } }, orderBy: { next_followup_date: 'asc' }, take: 200,
  });
  // one summary for the admin, in the same email (no extra jobs or reminders)
  const monthStart = new Date(`${ist(now, { year: 'numeric', month: '2-digit' }).split('/').reverse().join('-')}-01T00:00:00+05:30`);
  const since14 = new Date(`${ist(new Date(now.getTime() - 13 * 86400_000), { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-')}T00:00:00+05:30`);
  const [admitted, admittedMonth, bySource, byCloser, byStage, allBySource, recent, perBde] = await Promise.all([
    db.admissionEnquiry.count({ where: { status: 'Converted' } }),
    db.admissionEnquiry.count({ where: { status: 'Converted', closed_at: { gte: monthStart } } }),
    db.admissionEnquiry.groupBy({ by: ['source'], where: { status: 'Converted' }, _count: { _all: true } }),
    db.admissionEnquiry.groupBy({ by: ['closed_by_id'], where: { status: 'Converted' }, _count: { _all: true } }),
    db.admissionEnquiry.groupBy({ by: ['lead_stage'], where: { status: { in: ['New', 'Follow-up'] } }, _count: { _all: true } }),
    db.admissionEnquiry.groupBy({ by: ['source'], _count: { _all: true } }),
    db.admissionEnquiry.findMany({ where: { created_at: { gte: since14, lte: now } }, select: { created_at: true } }),
    db.admissionEnquiry.groupBy({ by: ['counsellor_id'], where: { status: { in: ['New', 'Follow-up'] } }, _count: { _all: true } }),
  ]);
  const ids = [...byCloser.map((c) => c.closed_by_id), ...perBde.map((c) => c.counsellor_id)].filter((x): x is number => !!x);
  const closers = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const startOfToday = new Date(endOfToday.getTime() - 86_399_000);
  const today = due.filter((l) => l.next_followup_date! >= startOfToday);
  const overdue = due.filter((l) => l.next_followup_date! < startOfToday);
  const web = leads.filter((l) => l.source === 'Website');
  const other = leads.filter((l) => l.source !== 'Website');
  const day = ist(now, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const subject = `${inst} — ${leads.length} new ${leads.length === 1 ? 'enquiry' : 'enquiries'}${web.length ? ` (${web.length} from the website)` : ''}, ${today.length} follow-up${today.length === 1 ? '' : 's'} today · ${ist(now, { day: 'numeric', month: 'short' })}`;

  const note = (n: string | null) => (n ?? '').replace(/\[ref:[^\]]*\]/g, '').trim().slice(0, 200);
  const row = (l: Lead) => `<tr><td style="padding:8px;border-top:1px solid #e5e7eb;vertical-align:top"><b>${esc(l.student_name)}</b><br><span style="color:#64748b;font-size:12px">${esc(l.enquiry_no)} · ${ist(l.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></td><td style="padding:8px;border-top:1px solid #e5e7eb;vertical-align:top"><a href="tel:${esc(l.phone)}" style="color:#0f2a5c">${esc(l.phone)}</a>${l.email ? `<br><a href="mailto:${esc(l.email)}" style="color:#0f2a5c;font-size:12px">${esc(l.email)}</a>` : ''}</td><td style="padding:8px;border-top:1px solid #e5e7eb;vertical-align:top">${esc(l.course?.code ?? '—')}${l.campaign_name ? `<br><span style="color:#64748b;font-size:12px">${esc(l.campaign_name)}</span>` : ''}${note(l.notes) ? `<br><span style="color:#64748b;font-size:12px;white-space:pre-line">${esc(note(l.notes))}</span>` : ''}</td></tr>`;
  const table = (title: string, rows: Lead[]) => rows.length ? `<h3 style="margin:22px 0 6px;font-size:15px;color:#0f2a5c">${esc(title)} (${rows.length})</h3><table width="100%" cellspacing="0" style="border-collapse:collapse;font-size:14px">${rows.map(row).join('')}</table>` : '';
  type Due = (typeof due)[number];
  const when = (l: Due) => ist(l.next_followup_date!, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const lastNote = (l: Due) => (l.enquiryFollowups[0]?.notes ?? note(l.notes).split('\n').find((x) => /^remarks?:/i.test(x))?.replace(/^remarks?:\s*/i, '') ?? '').split('\n')[0].slice(0, 120);
  /** The message the admin forwards to the BDE. */
  const reminder = (l: Due) => `Reminder${l.counsellor ? ` for ${l.counsellor.name.split(' ')[0]}` : ''}: call ${l.student_name} (${l.phone}) at ${when(l)} - ${l.course_interest ?? l.course?.code ?? 'course not known'}${l.lead_stage ? `, ${l.lead_stage}` : ''}.${lastNote(l) ? ` Last note: ${lastNote(l)}` : ''}`;
  const waLink = (l: Due) => {
    const d = (l.counsellor?.phone ?? '').replace(/\D/g, '');
    const to = d.length === 10 ? `91${d}` : d.length >= 11 ? d : '';
    return `https://wa.me/${to}?text=${encodeURIComponent(reminder(l))}`;
  };
  const cell = 'padding:8px;border-top:1px solid #e5e7eb;vertical-align:top';
  const dueRow = (l: Due, withDay: boolean) => `<tr><td style="${cell};white-space:nowrap;font-weight:700;color:#b45309">${ist(l.next_followup_date!, withDay ? { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : { hour: 'numeric', minute: '2-digit' })}</td><td style="${cell}"><b>${esc(l.student_name)}</b> · <a href="tel:${esc(l.phone)}" style="color:#0f2a5c">${esc(l.phone)}</a><br><span style="color:#64748b;font-size:12px">${esc(l.course_interest ?? l.course?.code ?? '')}${l.lead_stage ? ` · ${esc(l.lead_stage)}` : ''} · ${esc(l.enquiry_no)}</span></td><td style="${cell};font-weight:600">${esc(l.counsellor?.name ?? 'Not allotted')}</td><td style="${cell};font-size:12px;color:#334155">${esc(reminder(l))}<br><a href="${esc(waLink(l))}" style="display:inline-block;margin-top:4px;padding:3px 8px;border-radius:6px;background:#16a34a;color:#fff;text-decoration:none;font-weight:600">Send on WhatsApp${l.counsellor?.phone ? '' : ' (pick contact)'}</a></td></tr>`;
  const dueTable = (title: string, color: string, rows: Due[], withDay: boolean) => rows.length ? `<h3 style="margin:22px 0 6px;font-size:15px;color:${color}">${esc(title)} (${rows.length})</h3><table width="100%" cellspacing="0" style="border-collapse:collapse;font-size:14px"><tr style="font-size:11px;color:#64748b;text-align:left"><th style="padding:4px 8px">When</th><th style="padding:4px 8px">Lead</th><th style="padding:4px 8px">Tell</th><th style="padding:4px 8px">Reminder</th></tr>${rows.map((l) => dueRow(l, withDay)).join('')}</table>` : '';
  const dueRows = dueTable("Today's scheduled follow-ups — please pass each to the BDE named", '#b45309', today, false) + dueTable('Overdue follow-ups', '#be123c', overdue, true);
  const chips = (items: [string, number][]) => items.length ? items.sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 8px;border-radius:999px;background:#f1f5f9;font-size:12px">${esc(k)} · <b>${n}</b></span>`).join('') : '<span style="color:#94a3b8;font-size:12px">None yet</span>';
  const summary = `<div style="margin:14px 0;padding:12px 14px;border-radius:10px;background:#ecfdf5;border:1px solid #a7f3d0"><div style="font-size:13px;color:#065f46"><b style="font-size:20px">${admitted}</b> admissions so far · <b>${admittedMonth}</b> this month</div><div style="margin-top:6px;font-size:12px;color:#065f46">By lead source: ${chips(bySource.map((x) => [x.source, x._count._all]))}</div><div style="margin-top:4px;font-size:12px;color:#065f46">Closed by: ${chips(byCloser.map((x) => [(x.closed_by_id && closers.get(x.closed_by_id)) || 'Not recorded', x._count._all]))}</div><div style="margin-top:4px;font-size:12px;color:#065f46">Open leads by stage: ${chips(byStage.map((x) => [x.lead_stage ?? 'No stage yet', x._count._all]))}</div></div>`;
  const empty = !leads.length && !due.length ? '<p style="color:#475569">Nothing new since the last digest and no follow-ups due.</p>' : '';
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:760px;margin:auto;color:#0f172a"><div style="background:#0f2a5c;color:#fff;padding:18px 20px;border-radius:12px 12px 0 0"><div style="font-size:12px;opacity:.8">Daily digest · ${esc(day)}</div><div style="font-size:19px;font-weight:700">${esc(inst)}</div></div><div style="border:1px solid #e5e7eb;border-top:0;padding:8px 20px 20px;border-radius:0 0 12px 12px"><p style="font-size:15px"><b>${leads.length}</b> new since the last digest · <b>${web.length}</b> from the website · <b>${today.length}</b> follow-ups today${overdue.length ? ` · <b style="color:#be123c">${overdue.length}</b> overdue` : ''}</p>${summary}${empty}${dueRows}${table('New from the website', web)}${table('Other new enquiries', other)}<p style="margin-top:18px;font-size:13px;color:#334155">The attached PDF has the same day as charts, for printing or sharing.</p><p style="margin-top:24px;font-size:12px;color:#94a3b8">Sent by VidyaOS · Timestamp India. Change the time and recipients under Settings → Leads — daily digest email.</p></div></div>`;
  const line = (l: Lead) => `- ${l.student_name} | ${l.phone}${l.email ? ' | ' + l.email : ''} | ${l.course?.code ?? '-'} | ${l.enquiry_no}`;
  const text = [`${inst} — daily digest, ${day}`, '', `${leads.length} new (${web.length} website), ${due.length} follow-ups due`, '', web.length ? 'WEBSITE\n' + web.map(line).join('\n') + '\n' : '', other.length ? 'OTHER\n' + other.map(line).join('\n') + '\n' : '', `ADMISSIONS SO FAR: ${admitted} (${admittedMonth} this month)\n`, today.length ? "TODAY'S FOLLOW-UPS\n" + today.map((l) => `- ${ist(l.next_followup_date!, { hour: 'numeric', minute: '2-digit' })} | ${l.student_name} | ${l.phone} | tell: ${l.counsellor?.name ?? 'not allotted'}`).join('\n') + '\n' : '', overdue.length ? 'OVERDUE\n' + overdue.map((l) => `- ${ist(l.next_followup_date!, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} | ${l.student_name} | ${l.phone} | ${l.counsellor?.name ?? 'not allotted'}`).join('\n') : ''].filter((s) => s !== '').join('\n');
  const stageColor = (k: string | null) => ({ Hot: '#e11d48', Warm: '#f97316', Cold: '#0284c7', RNR: '#7c3aed', 'Not Interested': '#64748b', DND: '#18181b', 'Fake / Junk': '#78716c' } as Record<string, string>)[k ?? ''] ?? '#cbd5e1';
  const days = Array.from({ length: 14 }, (_, i) => new Date(since14.getTime() + i * 86400_000));
  const dayKey = (d: Date) => ist(d, { day: '2-digit', month: '2-digit' });
  const followRow = (l: Due): FollowRow => ({ when: when(l), student: l.student_name, phone: l.phone, course: l.course_interest ?? l.course?.code ?? '-', stage: l.lead_stage ?? 'No stage', bde: l.counsellor?.name ?? 'Not allotted', reminder: reminder(l) });
  const pdf = await renderDigestPdf({
    institution: inst, day,
    kpis: [
      { label: 'New leads', value: leads.length, sub: `${web.length} from the website`, color: '#4f46e5' },
      { label: 'Follow-ups today', value: today.length, sub: 'scheduled calls', color: '#b45309' },
      { label: 'Overdue', value: overdue.length, sub: 'missed follow-ups', color: '#be123c' },
      { label: 'Admissions so far', value: admitted, sub: `${admittedMonth} this month`, color: '#059669' },
    ],
    byStage: [...LEAD_STAGES.map((x) => x.key as string), null].map((k) => ({ label: k ?? 'No stage', value: byStage.find((b) => b.lead_stage === k)?._count._all ?? 0, color: stageColor(k) })).filter((x) => x.value),
    bySource: allBySource.map((x) => ({ label: x.source, value: x._count._all })).sort((a, b) => b.value - a.value),
    perDay: days.map((d) => ({ label: ist(d, { day: 'numeric', month: 'short' }), value: recent.filter((r) => dayKey(r.created_at) === dayKey(d)).length })),
    byCloser: byCloser.map((x) => ({ label: (x.closed_by_id && closers.get(x.closed_by_id)) || 'Not recorded', value: x._count._all })).sort((a, b) => b.value - a.value),
    perBde: perBde.map((x) => ({ label: (x.counsellor_id && closers.get(x.counsellor_id)) || 'Not allotted', value: x._count._all })).sort((a, b) => b.value - a.value),
    today: today.map(followRow), overdue: overdue.map(followRow),
  });
  const pdfName = `lead-report-${ist(now, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('/').reverse().join('-')}.pdf`;
  return { subject, html, text, pdf, pdfName, counts: { new: leads.length, website: web.length, due: due.length } };
}

export async function sendViaResend(to: string[], subject: string, html: string, text: string, attachments?: { filename: string; content: Uint8Array }[]) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set.');
  const res = await fetch(`${process.env.RESEND_API_URL || 'https://api.resend.com'}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM || 'VidyaOS <no-reply@timestampindia.tech>', to, reply_to: process.env.MAIL_REPLY_TO || undefined, subject, html, text,
      attachments: attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString('base64') })) }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Each digest send counts as ONE alert against the monthly allowance, however many recipients it has. */
export async function logAlertEmails(to: string[], subject: string) {
  await db.notificationLog.create({ data: { recipient_name: `${to.length} recipient${to.length === 1 ? '' : 's'}`, recipient_contact: to.join(', ').slice(0, 250), channel: 'Email (alert)', subject, message: 'Morning digest', status: 'Sent', sent_at: new Date() } });
}

/** Scheduled run. Advances the window only after a successful send. */
export async function runDailyDigest(now = new Date()) {
  if (licenseProblem(await getLicense())) return { sent: false, reason: 'licence inactive' };
  const cfg = await getDigestConfig();
  if (!cfg.enabled) return { sent: false, reason: 'digest switched off' };
  if (!cfg.recipients.length) return { sent: false, reason: 'no recipients' };
  if (!process.env.RESEND_API_KEY) return { sent: false, reason: 'RESEND_API_KEY not set' };
  const since = cfg.last_sent ?? new Date(now.getTime() - 24 * 3600_000);
  const to = cfg.recipients;
  try { await allowance('email_alert', 1); } catch { return { sent: false, reason: 'alert email limit used up' }; } // one digest = one alert, however many people get it
  const d = await buildDigest(since, now);
  await sendViaResend(to, d.subject, d.html, d.text, [{ filename: d.pdfName, content: d.pdf }]);
  await logAlertEmails(to, d.subject);
  await setDigestSetting('last', now.toISOString());
  return { sent: true, to: to.length, ...d.counts };
}
