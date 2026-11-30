import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { requireModule } from '@/lib/auth';
import { ActionForm, SubmitButton } from '@/components/forms';
import { LinkButton, PageHeader } from '@/components/ui';
import { SendList } from '@/components/SendList';
import { recordManualSends } from '@/actions/campaigns';
import { audienceWhere, personalize, waNumber } from '@/lib/campaigns';
import { leadFacts } from '@/lib/leadFacts';
import { getLicense } from '@/lib/license';
import { quotaStatus } from '@/lib/quota';

export const metadata = { title: 'Send Campaign' };
export const dynamic = 'force-dynamic';

export default async function CampaignSend({ params }: { params: Promise<{ id: string }> }) {
  await requireModule('enquiries', 'edit');
  const id = Number((await params).id);
  const c = id ? await db.leadCampaign.findUnique({ where: { id } }) : null;
  if (!c || c.channel === 'Email') notFound();
  const inst = (await getLicense()).institution_name;
  const leads = await db.admissionEnquiry.findMany({ where: audienceWhere(c), include: { counsellor: { select: { name: true } } }, orderBy: { created_at: 'desc' }, take: 500 });
  const rows = leads.map((l) => {
    const message = personalize(c.message, l, inst);
    const f = leadFacts(l.notes);
    const nums = [{ who: 'Student', n: l.phone }, { who: 'Father', n: f.father }, { who: 'Mother', n: f.mother }]
      .map((x) => ({ who: x.who, n: waNumber(x.n ?? '') }))
      .filter((x, i, all) => x.n.length >= 11 && all.findIndex((y) => y.n === x.n) === i); // valid and not a repeat of an earlier number
    const links = nums.map((x) => ({
      who: x.who,
      href: c.channel === 'WhatsApp' ? `https://wa.me/${x.n}?text=${encodeURIComponent(message)}` : `sms:+${x.n}?body=${encodeURIComponent(message)}`,
    }));
    return { id: l.id, name: l.student_name, message, links };
  });
  const wa = c.channel === 'WhatsApp' ? (await quotaStatus()).find((q) => q.key === 'whatsapp')! : null;
  const capped = wa?.left != null && rows.length > wa.left;
  const shown = capped ? rows.slice(0, wa!.left!) : rows;
  return (
    <div className="space-y-4">
      {wa?.left != null && (
        <div className={`rounded-xl border px-4 py-2 text-xs ${capped ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          <b>{wa.left}</b> WhatsApp messages left this month (limit {wa.limit}).{capped ? ` Only the first ${wa.left} leads are listed.` : ''}
        </div>
      )}
      <PageHeader title={c.name} subtitle={`${c.channel} · ${rows.length} lead${rows.length === 1 ? '' : 's'}`} actions={<LinkButton href="/campaigns">← All campaigns</LinkButton>} />
      <ActionForm action={recordManualSends} hidden={{ id: c.id }} reset={false} className="space-y-3">
        <SendList rows={shown} channel={c.channel} />
        <SubmitButton tone="emerald">Mark ticked leads as sent</SubmitButton>
        <p className="text-[11px] text-slate-500">Marking adds a call note to each lead (“{c.channel} campaign sent”) so the team can see who has been messaged.</p>
      </ActionForm>
    </div>
  );
}
