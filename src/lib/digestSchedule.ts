import 'server-only';
import { Schedules, SchedulesApiError } from '@vercel/schedules';

/** The morning digest runs once a day at the admin's chosen time (India time), via a Vercel dynamic schedule. */
export const DIGEST_SCHEDULE = 'daily-digest';
export const DIGEST_TOPIC = 'daily-digest';
export const DEFAULT_DIGEST_TIME = '07:00';

export const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const cronFor = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${m} ${h} * * *`; };

/**
 * Creates or moves the daily schedule and switches it on/off. Returns a note for the admin when the schedule
 * could not be changed (e.g. running on a computer instead of Vercel), so saving the settings never fails because of it.
 */
export async function syncDigestSchedule(time: string, enabled: boolean): Promise<string | null> {
  const expression = { type: 'cron' as const, cron: cronFor(time) };
  try {
    try {
      await Schedules.update({ name: DIGEST_SCHEDULE, expression, timezone: 'Asia/Kolkata' });
    } catch (e) {
      if (!(e instanceof SchedulesApiError && e.code === 'not_found')) throw e;
      await Schedules.create({ name: DIGEST_SCHEDULE, target: { topic: DIGEST_TOPIC }, expression, timezone: 'Asia/Kolkata' });
    }
    try {
      if (enabled) await Schedules.enable({ name: DIGEST_SCHEDULE });
      else await Schedules.disable({ name: DIGEST_SCHEDULE });
    } catch (e) {
      if (!(e instanceof SchedulesApiError && e.code === 'schedule_already_active')) throw e;
    }
    return null;
  } catch (e) {
    console.error('digest schedule sync failed', e);
    return 'The time is saved, but the email schedule could not be updated right now — save again in a minute.';
  }
}
