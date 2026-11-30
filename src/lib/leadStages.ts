/** How warm a lead is — set by the BDE after each call. Separate from `status` (New → Follow-up → Converted/Lost). */
export const LEAD_STAGES = [
  {
    key: 'Hot',
    meaning: 'Very interested and ready to join or apply soon. Call today and push for a campus visit or fee payment.',
    chip: 'bg-rose-600 text-white border-rose-600',
    card: 'border-rose-200 bg-rose-50',
  },
  {
    key: 'Warm',
    meaning: 'Interested but still deciding — comparing colleges, waiting for results or discussing fees. Follow up in 2–3 days.',
    chip: 'bg-orange-500 text-white border-orange-500',
    card: 'border-orange-200 bg-orange-50',
  },
  {
    key: 'Cold',
    meaning: 'Low interest or joining much later. Keep in touch now and then with updates, no pressure.',
    chip: 'bg-sky-600 text-white border-sky-600',
    card: 'border-sky-200 bg-sky-50',
  },
  {
    key: 'RNR',
    meaning: 'Ringing, No Response — called but nobody picked up. Try again at a different time of day.',
    chip: 'bg-violet-600 text-white border-violet-600',
    card: 'border-violet-200 bg-violet-50',
  },
  {
    key: 'Not Interested',
    meaning: 'Clearly said no (joined elsewhere, wrong course, etc.). No more follow-up calls.',
    chip: 'bg-slate-500 text-white border-slate-500',
    card: 'border-slate-200 bg-slate-50',
  },
  {
    key: 'DND',
    meaning: 'Do Not Disturb — asked not to be contacted. Never call or message; they are left out of bulk messages.',
    chip: 'bg-zinc-900 text-white border-zinc-900',
    card: 'border-zinc-300 bg-zinc-100',
  },
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number]['key'];
export const LEAD_STAGE_KEYS = LEAD_STAGES.map((s) => s.key) as unknown as [LeadStage, ...LeadStage[]];
/** Stages that must never receive bulk WhatsApp/SMS/Email. */
export const NO_CONTACT_STAGES: LeadStage[] = ['DND', 'Not Interested'];
export const CLOSED_STATUSES = ['Converted', 'Lost'];

export function stageChip(stage: string | null | undefined) {
  return LEAD_STAGES.find((s) => s.key === stage)?.chip ?? 'bg-white text-slate-500 border-dashed border-slate-300';
}
