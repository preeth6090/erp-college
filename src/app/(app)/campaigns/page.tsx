import { db } from '@/lib/db';
import { requireModule } from '@/lib/auth';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Badge, Card, LinkButton, PageHeader } from '@/components/ui';
import { CampaignForm } from '@/components/CampaignForm';
import { deleteCampaign, loadSuggestedCampaigns, sendEmailCampaign } from '@/actions/campaigns';
import { audienceWhere } from '@/lib/campaigns';
import { stageChip } from '@/lib/leadStages';
import { fmtDate } from '@/lib/format';

export const metadata = { title: 'Send Campaign' };
export const dynamic = 'force-dynamic';

export default async function Campaigns() {
  await requireModule('enquiries', 'edit');
  const campaigns = await db.leadCampaign.findMany({ orderBy: { created_at: 'asc' } });
  const counts = await Promise.all(campaigns.map((c) => db.admissionEnquiry.count({ where: audienceWhere(c) })));
  const emailReady = !!process.env.RESEND_API_KEY;
  return (
    <div className="space-y-4">
      <PageHeader title="Send Campaign" subtitle="Saved messages for groups of leads — pick one and send." />
      <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
        <b>Email</b> campaigns are sent straight away. <b>WhatsApp</b> and <b>SMS</b> open a send list: each lead with the message ready — tap to open WhatsApp/SMS on your phone or computer and press send, then mark them done.
        Fully automatic bulk WhatsApp needs a WhatsApp Business API provider (Interakt, AiSensy, Gupshup…) — it can be connected later.
        DND, Not Interested and Fake / Junk leads are never included.
      </div>

      {campaigns.length === 0 && (
        <Card title="No campaigns yet">
          <div className="flex flex-wrap items-center gap-3 p-4">
            <p className="text-sm text-slate-600">Start with four ready-made ones (Hot, Warm, RNR, new-lead welcome) and edit the wording — or create your own below.</p>
            <ActionForm action={loadSuggestedCampaigns} reset={false}><SubmitButton tone="emerald">Add ready-made campaigns</SubmitButton></ActionForm>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {campaigns.map((c, i) => {
          const n = counts[i];
          const stages = c.stages.split(',').filter(Boolean);
          return (
            <Card key={c.id} title={c.name} actions={<Badge tone={c.channel === 'Email' ? 'blue' : c.channel === 'WhatsApp' ? 'green' : 'amber'}>{c.channel}</Badge>}>
              <div className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                  To:
                  {stages.length ? stages.map((s) => <span key={s} className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${stageChip(s === 'none' ? null : s)}`}>{s === 'none' ? 'No stage yet' : s}</span>) : <span className="font-semibold">every open lead</span>}
                  {c.course_contains && <span>· interested in “{c.course_contains}”</span>}
                  <span className="ml-auto text-sm font-bold text-slate-800">{n} lead{n === 1 ? '' : 's'}</span>
                </div>
                {c.subject && <div className="text-xs"><span className="text-slate-500">Subject:</span> {c.subject}</div>}
                <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{c.message}</p>
                <div className="flex flex-wrap items-center gap-2">
                  {c.channel === 'Email' ? (
                    <ActionForm action={sendEmailCampaign} hidden={{ id: c.id }} reset={false} inline>
                      <SubmitButton tone="emerald">{emailReady ? `Send ${n} email${n === 1 ? '' : 's'} now` : 'Email not set up'}</SubmitButton>
                    </ActionForm>
                  ) : (
                    <LinkButton href={`/campaigns/${c.id}`} tone="indigo">Open send list ({n})</LinkButton>
                  )}
                  <span className="text-[11px] text-slate-500">{c.last_sent_at ? `Last sent ${fmtDate(c.last_sent_at)} to ${c.last_sent_count}` : 'Never sent'}</span>
                  <details className="ml-auto text-xs">
                    <summary className="cursor-pointer font-semibold text-indigo-600">Edit</summary>
                    <div className="mt-3"><CampaignForm c={c} /></div>
                    <ActionForm action={deleteCampaign} hidden={{ id: c.id }} reset={false} className="mt-3"><SubmitButton tone="slate">Delete this campaign</SubmitButton></ActionForm>
                  </details>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Card title="New campaign">
        <div className="p-4"><CampaignForm c={null} /></div>
      </Card>
    </div>
  );
}
