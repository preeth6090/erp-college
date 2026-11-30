import { handleCallback } from '@vercel/queue';
import type { ScheduleQueueMessage } from '@vercel/schedules';
import { db } from '@/lib/db';
import { runDailyDigest } from '@/lib/digest';

/**
 * Private queue consumer: Vercel's scheduler puts one message here each day at the time set in
 * Settings → morning digest. Not reachable from the web. A failed send is retried by the queue.
 */
export const POST = handleCallback(async (message: ScheduleQueueMessage) => {
  // the same occurrence can be delivered twice — send at most once per occurrence
  const key = 'digest.last_execution';
  const done = await db.systemSetting.findUnique({ where: { key } });
  if (done?.value === message.executionId) return;
  // after an outage, old occurrences are replayed — skip anything more than 6 hours late
  if (Date.now() - new Date(message.scheduledAt).getTime() > 6 * 3600_000) return;
  const result = await runDailyDigest();
  console.log('daily digest', JSON.stringify(result));
  await db.systemSetting.upsert({ where: { key }, update: { value: message.executionId }, create: { key, group_name: 'digest', value: message.executionId } });
});
