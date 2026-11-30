import { db } from '@/lib/db';
import { can, requireModule } from '@/lib/auth';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Badge, Card, Field, LinkButton, PageHeader, inputCls } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { addFollowup } from '@/actions/admissions';
import { LeadFilters } from '@/components/LeadFilters';
import { leadFacts } from '@/lib/leadFacts';
import Link from 'next/link';
import type { Prisma } from '@prisma/client';
import { LEAD_STAGES, stageChip, stageBar, dateToIstInput, fmtFollowup } from '@/lib/leadStages';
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
  const [admitted, admittedMonth, bySource, byCloser, dueToday, totalLeads, openLeads, leadsMonth] = await Promise.all([
    db.admissionEnquiry.count({ where: { status: 'Converted' } }),
    db.admissionEnquiry.count({ where: { status: 'Converted', closed_at: { gte: monthStart } } }),
    db.admissionEnquiry.groupBy({ by: ['source'], where: { status: 'Converted' }, _count: { _all: true } }),
    db.admissionEnquiry.groupBy({ by: ['closed_by_id'], where: { status: 'Converted' }, _count: { _all: true } }),
    db.admissionEnquiry.count({ where: { status: { in: ['New', 'Follow-up'] }, next_followup_date: { lte: new Date(`${dateToIstInput(new Date()).slice(0, 10)}T23:59:59+05:30`) } } }),
    db.admissionEnquiry.count(),
    db.admissionEnquiry.count({ where: { status: { in: ['New', 'Follow-up'] } } }),
    db.admissionEnquiry.count({ where: { created_at: { gte: monthStart } } }),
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
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Link href="?" className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 hover:shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700">Total leads</div>
          <div className="mt-1 text-3xl font-extrabold text-indigo-800">{totalLeads}</div>
          <div className="text-xs text-indigo-700">{openLeads} open · {leadsMonth} this month</div>
        </Link>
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
        <div className="divide-y divide-slate-100">
          {enquiries.length === 0 && <p className="px-5 py-10 text-center text-sm text-slate-500">No leads match. Try clearing the search or filters.</p>}
          {enquiries.map((e) => {
            const due = e.next_followup_date && ['New', 'Follow-up'].includes(e.status) ? e.next_followup_date : null;
            const course = e.course_interest ?? e.course?.name;
            return (
              <article key={e.id} className="relative px-4 py-4 sm:px-5">
                <span className={`absolute inset-y-3 left-0 w-1 rounded-r ${stageBar(e.lead_stage)}`} aria-hidden />
                <input type="checkbox" id={`upd-${e.id}`} className="peer sr-only" />
                <div className="grid gap-x-6 gap-y-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto]">
                  {/* who + how to reach them */}
                  <LeadCard name={e.student_name} phone={e.phone} notes={e.notes} meta={`${e.enquiry_no} · ${fmtDate(e.created_at)}`} />

                  {/* where the lead stands */}
                  <div className="space-y-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stageChip(e.lead_stage)}`}>{e.lead_stage ?? 'No stage'}</span>
                      <Badge>{e.status}</Badge>
                      {due && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${due < now ? 'bg-rose-100 text-rose-700' : 'bg-amber-50 text-amber-800'}`}>{due < now ? 'Overdue · ' : 'Call · '}{fmtFollowup(due)}</span>}
                    </div>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                      <dt className="text-slate-400">Course</dt><dd className="font-medium text-slate-800">{course ?? <span className="font-normal text-slate-400">Not known</span>}</dd>
                      <dt className="text-slate-400">Source</dt><dd className="text-slate-700">{e.source}{e.campaign_name ? <span className="text-slate-400"> · {e.campaign_name}</span> : null}</dd>
                      <dt className="text-slate-400">BDE</dt><dd className="text-slate-700">{e.counsellor ? <>{e.counsellor.name}{e.assignedBy ? <span className="text-slate-400"> · by {e.assignedBy.name}</span> : null}</> : <span className="text-slate-400">Not allotted</span>}</dd>
                      {e.status === 'Converted' && <><dt className="text-slate-400">Admission</dt><dd className="font-semibold text-emerald-700">Admitted{e.closed_at ? ` ${fmtDate(e.closed_at)}` : ''}<span className="font-normal text-slate-500"> · closed by {e.closedBy?.name ?? '—'}</span></dd></>}
                      {e.status === 'Lost' && e.closedBy && <><dt className="text-slate-400">Closed</dt><dd className="text-slate-600">by {e.closedBy.name}{e.lost_reason ? ` · ${e.lost_reason}` : ''}</dd></>}
                      {e.discount && <><dt className="text-slate-400">Discount</dt><dd><span className="rounded bg-violet-50 px-1.5 py-0.5 font-medium text-violet-700">{e.discount}</span></dd></>}
                    </dl>
                  </div>

                  {/* what was said */}
                  <div className="md:col-span-2 xl:col-span-1"><CallNotes calls={e.enquiryFollowups} remarks={e.notes} /></div>

                  <div className="flex items-start md:col-span-2 md:justify-end xl:col-span-1">
                    <label htmlFor={`upd-${e.id}`} className="cursor-pointer select-none rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-700">Update</label>
                  </div>
                </div>

                {/* edit panel — opens from the Update button */}
                <div className="mt-3 hidden rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 peer-checked:block">
                  <ActionForm action={addFollowup} hidden={{ id: e.id }} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" inline>
                    <Field label="Stage">
                      <select name="lead_stage" defaultValue={e.lead_stage ?? ''} className={inputCls + ' py-1.5 text-xs'}>
                        <option value="">Not set</option>
                        {LEAD_STAGES.map((s) => <option key={s.key}>{s.key}</option>)}
                      </select>
                    </Field>
                    <Field label="Status">
                      <select name="status" defaultValue={e.status} className={inputCls + ' py-1.5 text-xs'}>
                        {['New', 'Follow-up', 'Converted', 'Lost'].map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </Field>
                    <Field label="Next call">
                      <input type="datetime-local" name="followup_at" defaultValue={dateToIstInput(e.next_followup_date)} className={inputCls + ' py-1.5 text-xs'} />
                    </Field>
                    {canEdit ? (
                      <Field label="Allot to">
                        <select name="counsellor_id" defaultValue={e.counsellor_id ?? ''} className={inputCls + ' py-1.5 text-xs'}>
                          <option value="">Not allotted</option>
                          {bdeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </Field>
                    ) : <div className="hidden lg:block" />}
                    {canEdit && (
                      <>
                        <Field label="Interested in"><input name="course_interest" list="course-choices" defaultValue={e.course_interest ?? ''} className={inputCls + ' py-1.5 text-xs'} /></Field>
                        <Field label="Discount offered"><input name="discount" defaultValue={e.discount ?? ''} placeholder="e.g. ₹10,000 off" className={inputCls + ' py-1.5 text-xs'} /></Field>
                      </>
                    )}
                    <Field label="Call note" className={canEdit ? 'sm:col-span-2' : 'sm:col-span-2 lg:col-span-4'}><input name="notes" placeholder="What happened on the call?" className={inputCls + ' py-1.5 text-xs'} /></Field>
                    <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
                      <SubmitButton>Save</SubmitButton>
                      <label htmlFor={`upd-${e.id}`} className="cursor-pointer px-2 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800">Close</label>
                    </div>
                  </ActionForm>
                </div>
              </article>
            );
          })}
        </div>
        <datalist id="course-choices">{courseChoices.map((c) => <option key={c} value={c} />)}</datalist>
      </Card>
    </div>
  );
}

type Call = { id: number; followup_at: Date; notes: string; user: { name: string } | null };

/** Every remark on a lead, as call notes: logged calls (newest first, who and when), then the remarks it arrived with. */
function CallNotes({ calls, remarks }: { calls: Call[]; remarks: string | null }) {
  const original = (remarks ?? '').replace(/\[ref:[^\]]*\]/g, '').trim();
  const latest = calls[0];
  const note = (c: Call) => (
    <li key={c.id}>
      <div className="text-[10px] font-medium text-slate-400">{fmtDate(c.followup_at)} · {c.user?.name ?? 'System'}</div>
      <div className="whitespace-pre-line text-xs text-slate-700">{c.notes}</div>
    </li>
  );
  if (!latest && !original) return <span className="text-xs text-slate-400">No notes yet</span>;
  return (
    <div className="min-w-0 text-xs">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Latest note</div>
      {latest ? (
        <>
          <div className="text-[10px] font-medium text-slate-400">{fmtDate(latest.followup_at)} · {latest.user?.name ?? 'System'}</div>
          <p className="line-clamp-3 whitespace-pre-line text-slate-700">{latest.notes}</p>
        </>
      ) : <p className="line-clamp-3 whitespace-pre-line text-slate-600">{original}</p>}
      {(calls.length > 1 || (latest && original)) && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[11px] font-semibold text-indigo-600">
            {calls.length > 1 ? `${calls.length - 1} earlier note${calls.length - 1 === 1 ? '' : 's'}` : 'Enquiry details'}{calls.length > 1 && original ? ' + enquiry details' : ''}
          </summary>
          <ul className="mt-2 space-y-2 border-l-2 border-slate-100 pl-2">{calls.slice(1).map(note)}</ul>
          {latest && original && <div className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">{original}</div>}
        </details>
      )}
    </div>
  );
}


const dialable = (p?: string) => (p ? p.replace(/[^\d+]/g, '') : '');

/** Name, then everything a caller needs at a glance: tap-to-dial numbers, board, marks and hostel/day scholar. */
function LeadCard({ name, phone, notes, meta }: { name: string; phone: string; notes: string | null; meta: string }) {
  const f = leadFacts(notes);
  // one chip per distinct number; "Student · Father" when they share one
  const phones: { who: string[]; n: string }[] = [];
  for (const x of [{ who: 'Student', n: phone }, { who: 'Father', n: f.father }, { who: 'Mother', n: f.mother }]) {
    if (!x.n || dialable(x.n).length < 7) continue;
    const same = phones.find((p) => dialable(p.n).slice(-10) === dialable(x.n!).slice(-10));
    if (same) same.who.push(x.who); else phones.push({ who: [x.who], n: x.n });
  }
  const facts = [
    f.board && f.board.length <= 5 ? f.board.toUpperCase() : f.board,
    f.tenth && `10th ${f.tenth}%`,
    f.twelfth && `12th ${f.twelfth}%`,
    f.neet && `NEET ${f.neet}`,
  ].filter(Boolean) as string[];
  return (
    <div className="min-w-0 pl-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-[15px] font-semibold text-slate-900">{name}</h3>
        <span className="font-mono text-[11px] text-slate-400">{meta}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {phones.map((p) => (
          <a key={p.n} href={`tel:${dialable(p.n)}`} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700">
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-3 w-3 text-indigo-500" aria-hidden="true"><path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h1.15a1.5 1.5 0 0 1 1.46 1.14l.6 2.42a1.5 1.5 0 0 1-.66 1.62l-.98.65a11.04 11.04 0 0 0 5.1 5.1l.65-.98a1.5 1.5 0 0 1 1.62-.66l2.42.6A1.5 1.5 0 0 1 18 13.35v1.15a1.5 1.5 0 0 1-1.5 1.5h-1A13.5 13.5 0 0 1 2 4.5v-1Z" /></svg>
            <span className="font-medium tabular-nums">{p.n}</span>
            <span className="text-[10px] text-slate-400">{p.who.join(' · ')}</span>
          </a>
        ))}
      </div>
      {(facts.length > 0 || f.stay) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {facts.map((t) => <span key={t} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{t}</span>)}
          {f.stay && <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${/hostel/i.test(f.stay) ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{f.stay}</span>}
        </div>
      )}
    </div>
  );
}
