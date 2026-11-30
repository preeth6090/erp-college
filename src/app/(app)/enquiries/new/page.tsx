import { db } from '@/lib/db';
import { requireModule } from '@/lib/auth';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Card, FormGrid, Input, PageHeader, Select } from '@/components/ui';
import { storeEnquiry } from '@/actions/admissions';
import { LEAD_STAGES } from '@/lib/leadStages';
import { assignableUsers } from '@/lib/leadAssignees';

export const metadata = { title: 'Add Student' };
export const dynamic = 'force-dynamic';

/** Add a lead by hand (walk-in, phone call, referral). Website leads arrive on their own. */
export default async function AddStudent() {
  await requireModule('enquiries', 'edit');
  const [courses, counsellors, interests] = await Promise.all([
    db.course.findMany(),
    assignableUsers(),
    db.admissionEnquiry.findMany({ where: { course_interest: { not: null } }, distinct: ['course_interest'], select: { course_interest: true }, take: 200 }),
  ]);
  const courseChoices = [...new Set([...interests.map((i) => i.course_interest!), ...courses.map((c) => c.name)])].sort();
  return (
    <div className="space-y-4">
      <PageHeader title="Add Student" />
      <Card title="New student lead (walk-in / phone / referral)">
        <div className="p-4">
          <p className="mb-3 text-xs text-slate-500">Website enquiries and applications are added automatically — use this only for leads that come in some other way. The lead then appears in Enquiry &amp; CRM.</p>
          <ActionForm action={storeEnquiry}>
            <FormGrid>
              <Input label="Student Name *" name="student_name" required />
              <Input label="Mobile Number *" name="phone" required />
              <Input label="Email" name="email" type="email" />
              <Input label="Interested in (course) *" name="course_interest" list="course-choices" required placeholder="e.g. Science (PCMB)" />
              <Select label="Source" name="source" options={['Walk-in', 'Telephone', 'Online', 'Campaign', 'Referral', 'Website']} />
              <Select label="Lead Stage" name="lead_stage" placeholder="Not set" options={LEAD_STAGES.map((s) => s.key)} />
              <Select label="Allot to BDE / Telecaller" name="counsellor_id" placeholder="Not allotted yet" options={counsellors.map((u) => ({ value: u.id, label: u.name }))} />
              <Input label="Campaign / Reference" name="campaign_name" />
              <Input label="Schedule follow-up (date & time)" name="followup_at" type="datetime-local" />
              <Input label="Discount offered" name="discount" placeholder="e.g. ₹10,000 off tuition" />
            </FormGrid>
            <datalist id="course-choices">{courseChoices.map((c) => <option key={c} value={c} />)}</datalist>
            <SubmitButton>Add Student</SubmitButton>
          </ActionForm>
        </div>
      </Card>
    </div>
  );
}
