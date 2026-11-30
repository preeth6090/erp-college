'use server';

import { z } from 'zod';
import { db } from '@/lib/db';
import { run, audit, UserError, type ActionState } from '@/lib/action';
import { parse, str, optStr, int } from '@/lib/validators';
import { getLicense } from '@/lib/license';
import { CHANNELS, SUGGESTED, audienceWhere, personalize } from '@/lib/campaigns';
import { allowance, quotaChanged } from '@/lib/quota';

const G = { module: 'enquiries' } as const; // BDEs and admins; not telecallers

export async function saveCampaign(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (user) => {
    const d = parse(z.object({
      id: z.preprocess((v) => (v === '' || v == null ? undefined : v), int(1).optional()),
      name: str(120), channel: z.enum(CHANNELS), course_contains: optStr(100), subject: optStr(200), message: str(2000),
    }), fd);
    const stages = fd.getAll('stages').map(String).filter(Boolean).join(',');
    if (d.channel === 'Email' && !d.subject) throw new UserError('An email campaign needs a subject.');
    const data = { name: d.name, channel: d.channel, stages, course_contains: d.course_contains ?? null, subject: d.subject ?? null, message: d.message };
    if (d.id) await db.leadCampaign.update({ where: { id: d.id }, data });
    else await db.leadCampaign.create({ data: { ...data, created_by_id: user.id } });
    return d.id ? 'Campaign updated.' : 'Campaign saved.';
  });
}

export async function deleteCampaign(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async () => {
    const { id } = parse(z.object({ id: int(1) }), fd);
    await db.leadCampaign.delete({ where: { id } });
    return 'Campaign deleted.';
  });
}

export async function loadSuggestedCampaigns(_p: ActionState, _fd?: FormData): Promise<ActionState> {
  return run(G, async (user) => {
    if (await db.leadCampaign.count()) throw new UserError('You already have campaigns.');
    await db.leadCampaign.createMany({ data: SUGGESTED.map((s) => ({ ...s, created_by_id: user.id })) });
    return 'Added 4 ready-made campaigns. Edit the wording to suit you.';
  });
}

/** Email really goes out (through the same Resend account as the morning digest), 100 per request. */
export async function sendEmailCampaign(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (user) => {
    const { id } = parse(z.object({ id: int(1) }), fd);
    const c = await db.leadCampaign.findUniqueOrThrow({ where: { id } });
    if (c.channel !== 'Email') throw new UserError('This campaign is not an email campaign.');
    const key = process.env.RESEND_API_KEY;
    if (!key) throw new UserError('Email sending is not set up on the server (RESEND_API_KEY).');
    const inst = (await getLicense()).institution_name;
    const leads = await db.admissionEnquiry.findMany({ where: audienceWhere(c), include: { counsellor: { select: { name: true } } }, take: 1000 });
    const valid = leads.filter((l) => l.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(l.email));
    if (!valid.length) throw new UserError('No leads in this audience have an email address.');
    const allowed = await allowance('email_campaign', valid.length); // monthly limit set by the software owner
    const capped = allowed < valid.length;
    valid.splice(allowed);
    const from = process.env.MAIL_FROM || 'VidyaOS <no-reply@timestampindia.tech>';
    let sent = 0;
    for (let i = 0; i < valid.length; i += 100) {
      const chunk = valid.slice(i, i + 100);
      const res = await fetch(`${process.env.RESEND_API_URL || 'https://api.resend.com'}/emails/batch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(chunk.map((l) => ({
          from, to: [l.email!], reply_to: process.env.MAIL_REPLY_TO || undefined,
          subject: personalize(c.subject ?? c.name, l, inst), text: personalize(c.message, l, inst),
        }))),
      });
      if (!res.ok) {
        console.error('campaign email batch failed', res.status, (await res.text()).slice(0, 300));
        break;
      }
      await db.notificationLog.createMany({
        data: chunk.map((l) => ({ recipient_name: l.student_name, recipient_contact: l.email!, channel: 'Email', subject: c.name, message: personalize(c.message, l, inst), status: 'Sent', sent_at: new Date() })),
      });
      sent += chunk.length;
    }
    await db.leadCampaign.update({ where: { id }, data: { last_sent_at: new Date(), last_sent_count: sent } });
    await audit(user, 'CAMPAIGN_SENT', 'Enquiries', `${c.name}: ${sent} emails`);
    quotaChanged();
    if (!sent) throw new UserError('The email service refused the campaign. Check the sending domain and API key.');
    if (sent < valid.length) return `Sent ${sent} of ${valid.length} emails — the rest failed; try again later.`;
    return capped ? `Sent ${sent} emails — that used up this month's campaign email limit, so the rest were not sent.` : `Sent ${sent} emails.`;
  });
}

/** WhatsApp/SMS go out from the user's own phone one tap at a time; this records what they marked as sent. */
export async function recordManualSends(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (user) => {
    const { id } = parse(z.object({ id: int(1) }), fd);
    const ids = fd.getAll('lead').map(Number).filter((n) => n > 0);
    if (!ids.length) throw new UserError('Tick the leads you have sent the message to.');
    const c = await db.leadCampaign.findUniqueOrThrow({ where: { id } });
    const inst = (await getLicense()).institution_name;
    const leads = await db.admissionEnquiry.findMany({ where: { id: { in: ids } }, include: { counsellor: { select: { name: true } } } });
    if (c.channel === 'WhatsApp' && (await allowance('whatsapp', leads.length)) < leads.length) {
      throw new UserError(`Only ${await allowance('whatsapp', leads.length)} WhatsApp messages are left this month — untick some leads.`);
    }
    await db.notificationLog.createMany({
      data: leads.map((l) => ({ recipient_name: l.student_name, recipient_contact: l.phone, channel: c.channel, subject: c.name, message: personalize(c.message, l, inst), status: `Sent by hand (${user.name})`, sent_at: new Date() })),
    });
    await db.enquiryFollowup.createMany({
      data: leads.map((l) => ({ admission_enquiry_id: l.id, user_id: user.id, followup_at: new Date(), notes: `${c.channel} campaign "${c.name}" sent.`, outcome: 'Campaign' })),
    });
    await db.leadCampaign.update({ where: { id }, data: { last_sent_at: new Date(), last_sent_count: leads.length } });
    await audit(user, 'CAMPAIGN_SENT', 'Enquiries', `${c.name}: ${leads.length} ${c.channel} messages sent by hand`);
    quotaChanged();
    return `Recorded ${leads.length} ${c.channel} message${leads.length === 1 ? '' : 's'} as sent.`;
  });
}
