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
  {
    key: 'Fake / Junk',
    meaning: 'Fake, test or prank enquiry, wrong or invalid number, or a duplicate of another lead. Closed as Lost; never messaged.',
    chip: 'bg-stone-600 text-white border-stone-600',
    card: 'border-stone-300 bg-stone-100',
  },
] as const;

export type LeadStage = (typeof LEAD_STAGES)[number]['key'];
export const LEAD_STAGE_KEYS = LEAD_STAGES.map((s) => s.key) as unknown as [LeadStage, ...LeadStage[]];
/** Stages that must never receive bulk WhatsApp/SMS/Email. */
export const NO_CONTACT_STAGES: LeadStage[] = ['DND', 'Not Interested', 'Fake / Junk'];
/** Stages that close the lead as Lost when set. */
export const JUNK_STAGE: LeadStage = 'Fake / Junk';
export const CLOSED_STATUSES = ['Converted', 'Lost'];

/** Thin coloured edge on each lead card. */
export function stageBar(stage: string | null | undefined) {
  return ({ Hot: 'bg-rose-600', Warm: 'bg-orange-500', Cold: 'bg-sky-600', RNR: 'bg-violet-600', 'Not Interested': 'bg-slate-400', DND: 'bg-zinc-900', 'Fake / Junk': 'bg-stone-500' } as Record<string, string>)[stage ?? ''] ?? 'bg-slate-200';
}

export function stageChip(stage: string | null | undefined) {
  return LEAD_STAGES.find((s) => s.key === stage)?.chip ?? 'bg-white text-slate-500 border-dashed border-slate-300';
}

/** A `datetime-local` value ("2026-12-02T16:30") is India time; turn it into a real Date. */
export function istInputToDate(v: string | null | undefined): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** The value a `datetime-local` input needs to show a Date in India time. */
export function dateToIstInput(d: Date | null | undefined): string {
  if (!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** "Tue 2 Dec, 4:30 pm" in India time. */
export const fmtFollowup = (d: Date) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d);
