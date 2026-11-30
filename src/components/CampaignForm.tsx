import { ActionForm, SubmitButton } from '@/components/forms';
import { inputCls } from '@/components/ui';
import { saveCampaign } from '@/actions/campaigns';
import { LEAD_STAGES, NO_CONTACT_STAGES } from '@/lib/leadStages';

type C = { id: number; name: string; channel: string; stages: string; course_contains: string | null; subject: string | null; message: string } | null;

/** Create or edit a saved campaign. Server component: plain form posting to saveCampaign. */
export function CampaignForm({ c }: { c: C }) {
  const picked = new Set((c?.stages ?? '').split(',').filter(Boolean));
  const stageOpts = [...LEAD_STAGES.filter((s) => !NO_CONTACT_STAGES.includes(s.key)).map((s) => ({ v: s.key as string, l: s.key as string, chip: s.chip })), { v: 'none', l: 'No stage yet', chip: 'bg-white text-slate-600 border-dashed border-slate-300' }];
  return (
    <ActionForm action={saveCampaign} hidden={c ? { id: c.id } : undefined} reset={!c} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-medium text-slate-700 sm:col-span-2">Campaign name
          <input name="name" required defaultValue={c?.name ?? ''} placeholder="e.g. Hot leads — campus visit invite" className={inputCls + ' mt-1'} />
        </label>
        <label className="text-xs font-medium text-slate-700">Channel
          <select name="channel" defaultValue={c?.channel ?? 'WhatsApp'} className={inputCls + ' mt-1'}>
            <option>WhatsApp</option><option>SMS</option><option>Email</option>
          </select>
        </label>
      </div>
      <fieldset>
        <legend className="text-xs font-medium text-slate-700">Send to leads in these stages <span className="font-normal text-slate-500">(none ticked = every open lead)</span></legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {stageOpts.map((s) => (
            <label key={s.v} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1 text-xs">
              <input type="checkbox" name="stages" value={s.v} defaultChecked={picked.has(s.v)} />
              <span className={`rounded-full border px-2 py-0.5 font-semibold ${s.chip}`}>{s.l}</span>
            </label>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">DND, Not Interested and Fake / Junk leads are never included. Only open leads (New / Follow-up) are sent to.</p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-slate-700">Only leads interested in (optional)
          <input name="course_contains" defaultValue={c?.course_contains ?? ''} placeholder="e.g. PCMB, Commerce, NEET" className={inputCls + ' mt-1'} />
        </label>
        <label className="text-xs font-medium text-slate-700">Email subject (email only)
          <input name="subject" defaultValue={c?.subject ?? ''} placeholder="e.g. Your visit to {college}" className={inputCls + ' mt-1'} />
        </label>
      </div>
      <label className="block text-xs font-medium text-slate-700">Message
        <textarea name="message" required rows={4} defaultValue={c?.message ?? ''} className={inputCls + ' mt-1'}
          placeholder="Hi {name}, thank you for your interest in {course} at {college}…" />
        <span className="mt-1 block text-[11px] font-normal text-slate-500">Fill-ins: <code>{'{name}'}</code> student&apos;s first name · <code>{'{course}'}</code> course they want · <code>{'{bde}'}</code> their BDE · <code>{'{college}'}</code> your institution</span>
      </label>
      <SubmitButton>{c ? 'Save changes' : 'Save campaign'}</SubmitButton>
    </ActionForm>
  );
}
