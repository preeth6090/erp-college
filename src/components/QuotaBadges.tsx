import Link from 'next/link';
import { quotaStatus, type QuotaLine } from '@/lib/quota';

const MAIL = <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true"><path d="M3 4a2 2 0 0 0-2 2v.4l9 5.4 9-5.4V6a2 2 0 0 0-2-2H3Z" /><path d="m19 8.7-8.5 5.1a1 1 0 0 1-1 0L1 8.7V14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.7Z" /></svg>;
const BELL = <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true"><path d="M10 2a6 6 0 0 0-6 6v2.6l-1.3 2.6A1 1 0 0 0 3.6 15h12.8a1 1 0 0 0 .9-1.8L16 10.6V8a6 6 0 0 0-6-6Zm-2 14a2 2 0 0 0 4 0H8Z" /></svg>;
const WA = <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm4.5 12.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.5-.3Z" /></svg>;

/** "Messages left this month" beside the profile name (admins and the software owner only). */
export async function QuotaBadges({ href }: { href: string }) {
  const q = await quotaStatus();
  const get = (k: QuotaLine['key']) => q.find((x) => x.key === k)!;
  const items = [
    { line: get('email_alert'), icon: BELL, name: 'Alerts' },
    { line: get('email_campaign'), icon: MAIL, name: 'Mail' },
    { line: get('whatsapp'), icon: WA, name: 'WA' },
  ];
  const tone = (x: QuotaLine) =>
    x.limit === 0 ? 'border-slate-200 bg-slate-50 text-slate-400'
      : x.left != null && x.limit != null && x.left <= Math.max(3, x.limit * 0.1) ? 'border-rose-200 bg-rose-50 text-rose-700'
        : 'border-slate-200 bg-white text-slate-600';
  const title = q.map((x) => `${x.label}: ${x.used} used${x.limit != null ? ` of ${x.limit} (${x.left} left)` : ' (no limit)'}`).join('\n');
  return (
    <Link href={href} title={`Messages left this month\n${title}`} className="hidden items-center gap-1 sm:flex">
      {items.map(({ line, icon, name }) => (
        <span key={line.key} className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-1 text-[11px] font-semibold tabular-nums ${tone(line)}`}>
          {icon}<span className="hidden font-medium xl:inline">{name}</span>{line.left == null ? '∞' : line.left}
        </span>
      ))}
    </Link>
  );
}
