import Link from 'next/link';
import { quotaStatus } from '@/lib/quota';

/** Small "messages left this month" icons beside the profile name (admins and the software owner only). */
export async function QuotaBadges({ href }: { href: string }) {
  const q = await quotaStatus();
  const mail = q.filter((x) => x.key !== 'whatsapp');
  const wa = q.find((x) => x.key === 'whatsapp')!;
  const left = (x: (typeof q)[number]) => (x.left == null ? '∞' : String(x.left));
  const low = (x: (typeof q)[number]) => x.limit != null && x.left != null && x.left <= Math.max(5, x.limit * 0.1);
  const mailLow = mail.some(low);
  const title = q.map((x) => `${x.label}: ${x.used} used${x.limit != null ? ` of ${x.limit} (${x.left} left)` : ' (no limit)'}`).join('\n');
  const pill = 'hidden items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold sm:inline-flex';
  return (
    <Link href={href} title={`Messages this month\n${title}`} className="flex items-center gap-1.5">
      <span className={`${pill} ${mailLow ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-600'}`}>
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true"><path d="M3 4a2 2 0 0 0-2 2v.4l9 5.4 9-5.4V6a2 2 0 0 0-2-2H3Z" /><path d="m19 8.7-8.5 5.1a1 1 0 0 1-1 0L1 8.7V14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.7Z" /></svg>
        {left(mail[0])}
        <span className="sr-only">campaign emails left</span>
      </span>
      <span className={`${pill} ${low(wa) ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.5-.3Z" /></svg>
        {left(wa)}
        <span className="sr-only">WhatsApp messages left</span>
      </span>
    </Link>
  );
}
