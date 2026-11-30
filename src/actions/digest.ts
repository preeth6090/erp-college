'use server';

import { z } from 'zod';
import { run, audit, UserError, type ActionState } from '@/lib/action';
import { buildDigest, logAlertEmails, sendViaResend, setDigestSetting } from '@/lib/digest';
import { allowance, quotaChanged } from '@/lib/quota';
import { DEFAULT_DIGEST_TIME, isTime, syncDigestSchedule } from '@/lib/digestSchedule';

const G = { module: 'enquiries' } as const;

export async function saveDigest(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const emails = String(fd.get('recipients') ?? '').split(/[,\s;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const bad = emails.filter((e) => !z.string().email().safeParse(e).success);
    if (bad.length) throw new UserError(`Not a valid email: ${bad[0]}`);
    if (emails.length > 20) throw new UserError('Up to 20 recipients.');
    const time = String(fd.get('time') ?? DEFAULT_DIGEST_TIME);
    if (!isTime(time)) throw new UserError('Pick a valid time.');
    const enabled = fd.get('enabled') === 'on';
    await setDigestSetting('recipients', emails.join(','));
    await setDigestSetting('enabled', enabled ? '1' : '0');
    await setDigestSetting('time', time);
    const note = await syncDigestSchedule(time, enabled);
    await audit(actor, 'DIGEST_SAVED', 'Enquiries', `Morning digest ${enabled ? `on at ${time}` : 'off'}`);
    return note ?? (enabled ? `Saved. The digest will go out daily at ${time} (India time).` : 'Saved. The daily digest is switched off.');
  });
}

/** Sends the last 24 hours to the signed-in user only; does not move the real digest window. */
export async function sendTestDigest(_p: ActionState, _fd?: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    if (!actor.email) throw new UserError('Your account has no email address.');
    if (!process.env.RESEND_API_KEY) throw new UserError('Email sending is not set up on the server yet (RESEND_API_KEY).');
    await allowance('email_alert', 1); // a test counts as one alert email
    const d = await buildDigest(new Date(Date.now() - 24 * 3600_000));
    try { await sendViaResend([actor.email], `[Test] ${d.subject}`, d.html, d.text, [{ filename: d.pdfName, content: d.pdf }]); } catch { throw new UserError('The email service rejected the message. Check the sending domain and API key.'); }
    await logAlertEmails([actor.email], `[Test] ${d.subject}`);
    quotaChanged();
    return `Test digest sent to ${actor.email}.`;
  });
}
