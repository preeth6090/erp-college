import { db } from '@/lib/db';
import { can, requireModule } from '@/lib/auth';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Badge, Card, LinkButton, PageHeader, Table, Td, inputCls } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { addFollowup } from '@/actions/admissions';
import { LeadFilters } from '@/components/LeadFilters';
import Link from 'next/link';
import type { Prisma } from '@prisma/client';
import { LEAD_STAGES, stageChip, dateToIstInput, fmtFollowup } from '@/lib/leadStages';
import { assignableUsers } from '@/lib/leadAssignees';

export const metadata = { title: 'Enquiry & Admission CRM' };
export const dynamic = 'force-dynamic';

type Search = { q?: string; source?: string; status?: string; stage?: string; bde?: string; course?: string; from?: string; to?: string };

/** Every word must match some column: name, phone, email, enquiry no, source, campaign, status, stage, course, BDE, remarks or call notes. */
function searchWhere(q: string): Prisma.AdmissionEnquiryWhereInput[] {
  const has = (v: string) => ({ contains: v, mode: 'insensitive' as const });
  return q.split(/\s+/).filter(Boolean).slice(0, 6).map((w) => {
    const digits = w.replace(/\D/g, '');
    return {
      OR: [
        { enquiry_no: has(w) }, { student_name: has(w) }, { phone: has(w) }, { email: has(w) },
        { source: has(w) }, { campaign_name: has(w) }, { status: has(w) }, { lead_stage: has(w) },
        { notes: has(w) }, { lost_reason: has(w) }, { course_interest: has(w) },
        { course: { OR: [{ code: has(w) }, { name: has(w) }] } },
        { counsellor: { name: has(w) } }, { assignedBy: { name: has(w) } }, { closedBy: { name: has(w) } },
        { enquiryFollowups: { some: { notes: has(w) } } },
        ...(digits.length >= 4 && digits !== w ? [{ phone: { contains: digits } }] : []),
      ],
    };
  });
}

const dayStart = (s?: string) => (s && !Number.isNaN(Date.parse(s)) ? new Date(`${s}T00:00:00+05:30`) : undefined);

export default async function Enquiries({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireModule('enquiries');
  const canEdit = can(me, 'enquiries', 'edit'); // false for telecallers: lead list + stage/status/notes only
  const params = await searchParams;
  const { q, source, status, stage, bde, course, from, to } = params;
  const fromDate = dayStart(from);
  const toDate = dayStart(to) && new Date(dayStart(to)!.getTime() + 86400000);
  const where: Prisma.AdmissionEnquiryWhereInput = {
    ...(source ? { source } : {}),
    ...(status ? { status } : {}),
    ...(stage ? { lead_stage: stage === 'none' ? null : stage } : {}),
    ...(bde ? { counsellor_id: bde === 'none' ? null : bde === 'me' ? me.id : Number(bde) || -1 } : {}),
    ...(course ? { OR: [{ course_interest: course }, { course: { code: course } }] } : {}),
    ...(fromDate || toDate ? { created_at: { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lt: toDate } : {}) } } : {}),
    ...(q?.trim() ? { AND: searchWhere(q.trim()) } : {}),
  };
  const [enquiries, courses, counsellors, stageCounts] = await Promise.all([
    db.admissionEnquiry.findMany({
      where,
      include: {
        course: true, counsellor: { select: { name: true } }, assignedBy: { select: { name: true } }, closedBy: { select: { name: true } },
        enquiryFollowups: { orderBy: { followup_at: 'desc' }, take: 20, select: { id: true, followup_at: true, notes: true, user: { select: { name: true } } } },
      },
      orderBy: { created_at: 'desc' }, take: 500,
    }),
    db.course.findMany(),
    assignableUsers(),
    db.admissionEnquiry.groupBy({ by: ['lead_stage'], _count: { _all: true } }),
  ]);
  const monthStart = new Date(`${dateToIstInput(new Date()).slice(0, 7)}-01T00:00:00+05:30`);
  const [admitted, admittedMonth, bySource, byCloser, dueToday] = await Promise.all([
    db.admissionEnquiry.count({ where: { status: 'Converted' } }),
    db.admissionEnquiry.count({ where: { status: 'Converted', closed_at: { gte: monthStart } } }),
    db.admissionEnquiry.groupBy({ by: ['source'], where: { status: 'Converted' }, _count: { _all: true } }),
    db.admissionEnquiry.groupBy({ by: ['closed_by_id'], where: { status: 'Converted' }, _count: { _all: true } }),
    db.admissionEnquiry.count({ where: { status: { in: ['New', 'Follow-up'] }, next_followup_date: { lte: new Date(`${dateToIstInput(new Date()).slice(0, 10)}T23:59:59+05:30`) } } }),
  ]);
  const closerNames = new Map((await db.user.findMany({ where: { id: { in: byCloser.map((c) => c.closed_by_id).filter((x): x is number => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const now = new Date();
  const interests = await db.admissionEnquiry.findMany({ where: { course_interest: { not: null } }, distinct: ['course_interest'], select: { course_interest: true }, take: 200 });
  const courseChoices = [...new Set([...interests.map((i) => i.course_interest!), ...courses.map((c) => c.name)])].sort();
  const countFor = (s: string | null) => stageCounts.find((c) => c.lead_stage === s)?._count._all ?? 0;
  const bdeOptions = counsellors.map((u) => ({ value: u.id, label: `${u.name}${u.role?.slug === 'super_admin' ? ' (Admin)' : ''}` }));
  const filterHref = (s?: string) => {
    const p = new URLSearchParams(Object.entries(params).filter(([k, v]) => v && k !== 'stage') as [string, string][]);
    if (s) p.set('stage', s);
    return `?${p}`;
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Enquiry & CRM" actions={canEdit ? <LinkButton href="/enquiries/new" tone="indigo">+ Add Student</LinkButton> : undefined} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="?status=Converted" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 hover:shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Admissions so far</div>
          <div className="mt-1 text-3xl font-extrabold text-emerald-800">{admitted}</div>
          <div className="text-xs text-emerald-700">{admittedMonth} this month</div>
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Admissions by lead source</div>
          <div className="mt-2 flex flex-wrap gap-1.5">{bySource.length ? bySource.sort((a, b) => b._count._all - a._count._all).map((x) => <span key={x.source} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{x.source} · <b>{x._count._all}</b></span>) : <span className="text-xs text-slate-400">None yet</span>}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Admissions closed by</div>
          <div className="mt-2 flex flex-wrap gap-1.5">{byCloser.length ? byCloser.sort((a, b) => b._count._all - a._count._all).map((x) => <span key={x.closed_by_id ?? 0} className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">{(x.closed_by_id && closerNames.get(x.closed_by_id)) || 'Not recorded'} · <b>{x._count._all}</b></span>) : <span className="text-xs text-slate-400">None yet</span>}</div>
        </div>
        <div className={`rounded-2xl border p-4 ${dueToday ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'}`}>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Follow-ups due today / overdue</div>
          <div className="mt-1 text-3xl font-extrabold text-amber-800">{dueToday}</div>
          <div className="text-xs text-amber-700">Listed in the 7 AM email to the admin</div>
        </div>
      </div>
      <Card title="Lead stages — what each colour means" actions={stage ? <Link href={filterHref()} className="text-xs font-semibold text-indigo-600">Show all stages</Link> : undefined}>
        <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {LEAD_STAGES.map((s) => (
            <Link key={s.key} href={filterHref(s.key)} className={`rounded-xl border p-3 transition hover:shadow-sm ${s.card} ${stage === s.key ? 'ring-2 ring-slate-800' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${s.chip}`}>{s.key}</span>
                <span className="text-lg font-bold text-slate-800">{countFor(s.key)}</span>
              </div>
              <p className="mt-2 text-[11px] leading-snug text-slate-600">{s.meaning}</p>
            </Link>
          ))}
        </div>
        <p className="px-4 pb-3 text-[11px] text-slate-500">
          <Link href={filterHref('none')} className="font-semibold text-indigo-600">{countFor(null)} lead{countFor(null) === 1 ? '' : 's'} with no stage yet</Link>
          {' '}— new website leads start here; the BDE sets the stage after the first call. Status (New → Follow-up → Converted / Lost) tracks where the admission stands, and closing a lead records who closed it.
        </p>
      </Card>
      <Card title={`Enquiries (${enquiries.length}${enquiries.length === 500 ? '+' : ''})`} actions={
        <LeadFilters
          placeholder="Search name, phone, course, BDE, notes…"
          fields={[
            { key: 'stage', label: 'Stage', options: [...LEAD_STAGES.map((x) => ({ value: x.key, label: x.key })), { value: 'none', label: 'No stage yet' }] },
            { key: 'bde', label: 'Allotted to', options: [{ value: 'me', label: 'Me' }, { value: 'none', label: 'Not allotted' }, ...bdeOptions.map((o) => ({ value: String(o.value), label: o.label }))] },
            { key: 'status', label: 'Status', options: ['New', 'Follow-up', 'Converted', 'Lost'].map((x) => ({ value: x, label: x })) },
            { key: 'course', label: 'Interested in', options: courseChoices.map((x) => ({ value: x, label: x })) },
            { key: 'source', label: 'Source', options: ['Website', 'Walk-in', 'Telephone', 'Online', 'Campaign', 'Referral'].map((x) => ({ value: x, label: x })) },
            { key: 'from', label: 'Received from', type: 'date' },
            { key: 'to', label: 'Received to', type: 'date' },
          ]}
        />
      }>
        <Table head={['Enquiry No', 'Lead', 'Interested in', 'Lead source', 'Received', 'Stage', 'Allotted to', 'Status / Follow-up', 'Admission', 'Discount', 'Call notes', 'Update lead']}>
          {enquiries.map((e) => (
            <tr key={e.id}>
              <Td className="font-mono text-xs">{e.enquiry_no}</Td>
              <Td><LeadCard name={e.student_name} phone={e.phone} notes={e.notes} /></Td>
              <Td>{(e.course_interest ?? e.course?.name)
                ? <div className="max-w-[12rem] text-xs font-semibold text-slate-800">{e.course_interest ?? e.course?.name}</div>
                : <span className="text-xs text-slate-400">Not known</span>}</Td>
              <Td><Badge tone={e.source === 'Website' ? 'indigo' : 'slate'}>{e.source}</Badge>{e.campaign_name && <div className="mt-1 text-xs text-slate-500">{e.campaign_name}</div>}</Td>
              <Td className="whitespace-nowrap text-xs text-slate-500">{fmtDate(e.created_at)}</Td>
              <Td><span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stageChip(e.lead_stage)}`}>{e.lead_stage ?? 'Not set'}</span></Td>
              <Td className="text-xs">
                {e.counsellor ? <div className="font-medium text-slate-800">{e.counsellor.name}</div> : <div className="text-slate-400">Not allotted</div>}
                {e.counsellor && e.assigned_at && <div className="whitespace-nowrap text-[11px] text-slate-500">by {e.assignedBy?.name ?? '—'} · {fmtDate(e.assigned_at)}</div>}
              </Td>
              <Td>
                <Badge>{e.status}</Badge>
                {e.status === 'Lost' && e.closed_at && <div className="mt-1 whitespace-nowrap text-[11px] text-slate-500">Closed by {e.closedBy?.name ?? '—'}</div>}
                {e.next_followup_date && ['New', 'Follow-up'].includes(e.status) && (
                  <div className={`mt-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${e.next_followup_date < now ? 'bg-rose-100 text-rose-700' : 'bg-amber-50 text-amber-800'}`}>
                    {e.next_followup_date < now ? 'Overdue · ' : 'Call · '}{fmtFollowup(e.next_followup_date)}
                  </div>
                )}
              </Td>
              <Td className="text-xs">
                {e.status === 'Converted'
                  ? <div><div className="font-semibold text-emerald-700">Admitted{e.closed_at ? ` · ${fmtDate(e.closed_at)}` : ''}</div><div className="text-[11px] text-slate-500">Closed by {e.closedBy?.name ?? '—'}</div></div>
                  : <span className="text-slate-400">—</span>}
              </Td>
              <Td className="text-xs">{e.discount ? <span className="rounded bg-violet-50 px-1.5 py-0.5 font-medium text-violet-700">{e.discount}</span> : <span className="text-slate-400">—</span>}</Td>
              <Td><CallNotes calls={e.enquiryFollowups} remarks={e.notes} /></Td>
              <Td>
                <ActionForm action={addFollowup} hidden={{ id: e.id }} className="grid min-w-[17rem] grid-cols-2 gap-1" inline>
                  <select name="lead_stage" defaultValue={e.lead_stage ?? ''} aria-label="Lead stage" className={inputCls + ' py-1 text-xs'}>
                    <option value="">Stage: not set</option>
                    {LEAD_STAGES.map((s) => <option key={s.key}>{s.key}</option>)}
                  </select>
                  {canEdit && <select name="counsellor_id" defaultValue={e.counsellor_id ?? ''} aria-label="Allot to BDE" className={inputCls + ' py-1 text-xs'}>
                    <option value="">Not allotted</option>
                    {bdeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>}
                  <select name="status" defaultValue={e.status} aria-label="Status" className={inputCls + ' py-1 text-xs'}>
                    {['New', 'Follow-up', 'Converted', 'Lost'].map((s) => <option key={s}>{s}</option>)}
                  </select>
                  <input name="notes" placeholder="Call note (optional)" className={inputCls + ' py-1 text-xs'} />
                  <label className="col-span-2 flex items-center gap-1 text-[10px] font-medium text-slate-500">Next call
                    <input type="datetime-local" name="followup_at" defaultValue={dateToIstInput(e.next_followup_date)} aria-label="Schedule follow-up" className={inputCls + ' py-1 text-xs'} />
                  </label>
                  {canEdit && <input name="discount" defaultValue={e.discount ?? ''} placeholder="Discount offered (e.g. ₹10,000 off)" aria-label="Discount offered" className={inputCls + ' col-span-2 py-1 text-xs'} />}
                  {canEdit && <input name="course_interest" list="course-choices" defaultValue={e.course_interest ?? ''} placeholder="Interested in (course)" aria-label="Interested in" className={inputCls + ' col-span-2 py-1 text-xs'} />}
                  <div className="col-span-2"><SubmitButton tone="slate">Save</SubmitButton></div>
                </ActionForm>
              </Td>
            </tr>
          ))}
        </Table>
        <datalist id="course-choices">{courseChoices.map((c) => <option key={c} value={c} />)}</datalist>
      </Card>
    </div>
  );
}

type Call = { id: number; followup_at: Date; notes: string; user: { name: string } | null };

/** Every remark on a lead, as call notes: logged calls (newest first, who and when), then the remarks it arrived with. */
function CallNotes({ calls, remarks }: { calls: Call[]; remarks: string | null }) {
  const original = (remarks ?? '').replace(/\[ref:[^\]]*\]/g, '').trim();
  const note = (c: Call) => (
    <li key={c.id} className="border-l-2 border-slate-200 pl-2">
      <div className="text-[10px] font-semibold text-slate-500">{fmtDate(c.followup_at)} · {c.user?.name ?? 'System'}</div>
      <div className="whitespace-pre-line text-[11px] text-slate-700">{c.notes}</div>
    </li>
  );
  if (!calls.length && !original) return <span className="text-[11px] text-slate-400">No notes yet</span>;
  return (
    <div className="max-w-[18rem] space-y-1.5">
      {calls.length > 0 && <ul className="space-y-1.5">{calls.slice(0, 2).map(note)}</ul>}
      {calls.length > 2 && (
        <details className="text-[11px]">
          <summary className="cursor-pointer font-semibold text-indigo-600">{calls.length - 2} older call note{calls.length - 2 === 1 ? '' : 's'}</summary>
          <ul className="mt-1.5 space-y-1.5">{calls.slice(2).map(note)}</ul>
        </details>
      )}
      {original && (
        <details className="text-[11px]" open={!calls.length}>
          <summary className="cursor-pointer font-semibold text-slate-500">Lead remarks (from enquiry)</summary>
          <div className="mt-1 whitespace-pre-line text-slate-600">{original}</div>
        </details>
      )}
    </div>
  );
}


/** Reads "Label: value" lines the website lead arrived with (board, marks, parents' phones, hostel…). */
function leadFacts(notes: string | null) {
  const facts: Record<string, string> = {};
  for (const line of (notes ?? '').split('\n')) {
    const m = line.match(/^([^:]{2,40}):\s*(.+)$/);
    const key = m?.[1].trim().toLowerCase();
    if (m && key && !(key in facts)) facts[key] = m[2].trim(); // first value wins (a merged lead keeps its original details first)
  }
  const get = (...keys: string[]) => keys.map((k) => facts[k.toLowerCase()]).find(Boolean);
  return {
    father: get("Father's Phone"), mother: get("Mother's Phone"),
    board: get('Board'), tenth: get('10th Marks (%)'), twelfth: get('PUC/12th Marks (%)'), neet: get('NEET Score'),
    stay: get('Day Scholar or Hostel'),
  };
}

const dialable = (p?: string) => (p ? p.replace(/[^\d+]/g, '') : '');

/** Name, then everything a caller needs at a glance: tap-to-dial numbers, board, marks and hostel/day scholar. */
function LeadCard({ name, phone, notes }: { name: string; phone: string; notes: string | null }) {
  const f = leadFacts(notes);
  const phones = [
    { who: 'Student', n: phone },
    { who: 'Father', n: f.father },
    { who: 'Mother', n: f.mother },
  ].filter((x) => x.n && dialable(x.n).length >= 7);
  const facts = [
    f.board && `${f.board}`,
    f.tenth && `10th: ${f.tenth}%`,
    f.twelfth && `12th: ${f.twelfth}%`,
    f.neet && `NEET: ${f.neet}`,
  ].filter(Boolean);
  return (
    <div className="min-w-[11rem]">
      <div className="font-medium text-slate-900">{name}</div>
      <div className="mt-1 space-y-0.5">
        {phones.map((p) => (
          <a key={p.who} href={`tel:${dialable(p.n)}`} className="flex items-center gap-1.5 text-xs text-indigo-700 hover:underline">
            <span className="w-11 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{p.who}</span>
            <span className="font-mono">{p.n}</span>
          </a>
        ))}
      </div>
      {(facts.length > 0 || f.stay) && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {facts.map((t) => <span key={t as string} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{t}</span>)}
          {f.stay && <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${/hostel/i.test(f.stay) ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{f.stay}</span>}
        </div>
      )}
    </div>
  );
}
