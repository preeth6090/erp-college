import { db } from '@/lib/db';
import { can, requireModule } from '@/lib/auth';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Badge, Card, FormGrid, Input, PageHeader, Select, Table, Td, Textarea, inputCls } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { getDigestConfig } from '@/lib/digest';
import { saveDigest, sendTestDigest } from '@/actions/digest';
import { addFollowup, bulkNotifyEnquiries, storeEnquiry } from '@/actions/admissions';
import Link from 'next/link';
import type { Prisma } from '@prisma/client';
import { LEAD_STAGES, stageChip } from '@/lib/leadStages';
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
  const digest = await getDigestConfig();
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
  const filtered = Object.values(params).some(Boolean);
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
      <PageHeader title="Enquiry & Admission CRM" />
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
      {canEdit && (<>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Register Student Enquiry (Walk-in / Phone / Online)" className="lg:col-span-2">
          <ActionForm action={storeEnquiry}>
            <FormGrid>
              <Input label="Student Name *" name="student_name" required />
              <Input label="Mobile Number *" name="phone" required />
              <Input label="Email" name="email" type="email" />
              <Select label="Source" name="source" options={['Walk-in', 'Telephone', 'Online', 'Campaign', 'Referral', 'Website']} />
              <Input label="Interested in (course) *" name="course_interest" list="course-choices" required placeholder="e.g. Science (PCMB)" />
              <Select label="Link to course" name="course_id" placeholder="Optional" options={courses.map((c) => ({ value: c.id, label: c.code }))} />
              <Select label="Allot to BDE" name="counsellor_id" placeholder="Not allotted yet" options={bdeOptions} />
              <Select label="Lead Stage" name="lead_stage" placeholder="Not set" options={LEAD_STAGES.map((s) => s.key)} />
              <Input label="Campaign Name" name="campaign_name" />
              <Input label="Next Follow-up" name="next_followup_date" type="date" />
            </FormGrid>
            <SubmitButton>Add Enquiry</SubmitButton>
          </ActionForm>
        </Card>
        <Card title="Bulk Communication">
          <ActionForm action={bulkNotifyEnquiries}>
            <Select label="Channel" name="channel" options={['WhatsApp', 'SMS', 'Email']} />
            <Textarea label="Message" name="message" required placeholder="Message to all active leads..." />
            <SubmitButton tone="emerald">Send Bulk Campaign</SubmitButton>
          </ActionForm>
        </Card>
      </div>
      <Card title="Morning digest — one email at 7:00 AM">
        <div className="grid gap-4 lg:grid-cols-2">
          <ActionForm action={saveDigest} reset={false}>
            <p className="text-xs text-slate-500">Every morning at about 7:00 AM IST one email lists everything new since the last one (website leads first) and the follow-ups due.</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={digest.enabled} /> Send the morning digest</label>
            <Textarea label="Send to (emails, separated by commas)" name="recipients" defaultValue={digest.recipients.join(', ')} placeholder="admissions@yourcollege.in, principal@yourcollege.in" />
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
          <ActionForm action={sendTestDigest} reset={false}>
            <p className="text-xs text-slate-500">{digest.last_sent ? `Last sent ${fmtDate(digest.last_sent)}.` : 'Not sent yet.'} A test sends the last 24 hours to your own email only.</p>
            <SubmitButton tone="slate">Send me a test now</SubmitButton>
          </ActionForm>
        </div>
      </Card>
      </>)}
      <Card title={`Enquiries (${enquiries.length}${enquiries.length === 500 ? '+' : ''})`} actions={
        <form method="GET" className="flex flex-wrap items-center gap-2">
          <input type="search" name="q" defaultValue={q ?? ''} placeholder="Search name, phone, email, enquiry no, BDE, notes…" className={inputCls + ' w-72 py-1 text-xs'} />
          <select name="course" defaultValue={course ?? ''} className={inputCls + ' w-auto max-w-[14rem] py-1 text-xs'}><option value="">Any course interest</option>{courseChoices.map((c) => <option key={c}>{c}</option>)}</select>
          <label className="flex items-center gap-1 text-[11px] text-slate-500">From <input type="date" name="from" defaultValue={from ?? ''} className={inputCls + ' w-auto py-1 text-xs'} /></label>
          <label className="flex items-center gap-1 text-[11px] text-slate-500">To <input type="date" name="to" defaultValue={to ?? ''} className={inputCls + ' w-auto py-1 text-xs'} /></label>
          <select name="source" defaultValue={source ?? ''} className={inputCls + ' w-auto py-1 text-xs'}><option value="">All sources</option>{['Website', 'Walk-in', 'Telephone', 'Online', 'Campaign', 'Referral'].map((s) => <option key={s}>{s}</option>)}</select>
          <select name="status" defaultValue={status ?? ''} className={inputCls + ' w-auto py-1 text-xs'}><option value="">Any status</option>{['New', 'Follow-up', 'Converted', 'Lost'].map((s) => <option key={s}>{s}</option>)}</select>
          <select name="stage" defaultValue={stage ?? ''} className={inputCls + ' w-auto py-1 text-xs'}><option value="">Any stage</option>{LEAD_STAGES.map((s) => <option key={s.key}>{s.key}</option>)}<option value="none">No stage yet</option></select>
          <select name="bde" defaultValue={bde ?? ''} className={inputCls + ' w-auto py-1 text-xs'}><option value="">Anyone</option><option value="me">Allotted to me</option><option value="none">Not allotted</option>{bdeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          <button className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white">Search</button>
          {filtered && <Link href="?" className="text-xs font-semibold text-indigo-600">Clear</Link>}
        </form>
      }>
        <Table head={['Enquiry No', 'Lead', 'Interested in', 'Source / Campaign', 'Received', 'Stage', 'Allotted to', 'Status', 'Call notes', 'Update lead']}>
          {enquiries.map((e) => (
            <tr key={e.id}>
              <Td className="font-mono text-xs">{e.enquiry_no}</Td>
              <Td><div className="font-medium">{e.student_name}</div><div className="text-xs text-slate-500">{e.phone}</div></Td>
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
                {e.closed_at && <div className="mt-1 whitespace-nowrap text-[11px] text-slate-500">Closed by {e.closedBy?.name ?? '—'}<br />{fmtDate(e.closed_at)}</div>}
              </Td>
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
