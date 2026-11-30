import 'server-only';
import type { LeadCampaign, Prisma } from '@prisma/client';
import { NO_CONTACT_STAGES } from './leadStages';

export const CHANNELS = ['WhatsApp', 'SMS', 'Email'] as const;
export type Channel = (typeof CHANNELS)[number];

/** Which leads a campaign reaches. DND, Not Interested and Fake / Junk are never included, whatever the campaign says. */
export function audienceWhere(c: Pick<LeadCampaign, 'stages' | 'course_contains' | 'channel'>): Prisma.AdmissionEnquiryWhereInput {
  const picked = c.stages.split(',').map((s) => s.trim()).filter(Boolean);
  const named = picked.filter((s) => s !== 'none' && !NO_CONTACT_STAGES.includes(s as never));
  const stageOr: Prisma.AdmissionEnquiryWhereInput[] = [
    ...(named.length ? [{ lead_stage: { in: named } }] : []),
    ...(picked.includes('none') ? [{ lead_stage: null }] : []),
  ];
  return {
    status: { in: ['New', 'Follow-up'] },
    OR: stageOr.length ? stageOr : [{ lead_stage: null }, { lead_stage: { notIn: NO_CONTACT_STAGES } }],
    AND: [
      { OR: [{ lead_stage: null }, { lead_stage: { notIn: NO_CONTACT_STAGES } }] },
      ...(c.course_contains ? [{ course_interest: { contains: c.course_contains, mode: 'insensitive' as const } }] : []),
      ...(c.channel === 'Email' ? [{ email: { not: null } }, { NOT: { email: '' } }] : []),
    ],
  };
}

type Lead = { student_name: string; course_interest: string | null; counsellor?: { name: string } | null };

/** Fills {name}, {course} and {bde} in a message. */
export function personalize(message: string, l: Lead, institution: string) {
  const first = l.student_name.trim().split(/\s+/)[0] || 'there';
  return message
    .replace(/\{name\}/gi, first)
    .replace(/\{course\}/gi, l.course_interest ?? 'your chosen course')
    .replace(/\{bde\}/gi, l.counsellor?.name ?? 'our admissions team')
    .replace(/\{college\}/gi, institution || 'our college');
}

/** Phone number as WhatsApp wants it (India by default). */
export const waNumber = (p: string) => {
  const d = p.replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d.length === 11 && d.startsWith('0') ? `91${d.slice(1)}` : d;
};

/** Ready-made campaigns offered when none exist yet. */
export const SUGGESTED: Pick<LeadCampaign, 'name' | 'channel' | 'stages' | 'subject' | 'message'>[] = [
  {
    name: 'Hot leads — campus visit invite', channel: 'WhatsApp', stages: 'Hot', subject: null,
    message: 'Hi {name}, this is {bde} from {college}. Thank you for your interest in {course}. We would love to show you the campus and hostel — reply with a day and time that suits you this week.',
  },
  {
    name: 'Warm leads — gentle follow-up', channel: 'WhatsApp', stages: 'Warm', subject: null,
    message: 'Hi {name}, {bde} from {college} here. Just checking in about {course} admissions. Happy to answer any questions on fees, hostel or results — reply here or call us at 080 471 85111.',
  },
  {
    name: 'RNR — we tried calling', channel: 'SMS', stages: 'RNR', subject: null,
    message: 'Hi {name}, we tried calling you about {course} admission at {college}. Please call us back at 080 471 85111 at a convenient time.',
  },
  {
    name: 'New leads — welcome email', channel: 'Email', stages: 'none', subject: 'Thank you for your enquiry — {college}',
    message: 'Dear {name},\n\nThank you for your enquiry about {course} at {college}. Our admissions team will call you shortly. You can also reach us at 080 471 85111.\n\nRegards,\nAdmissions Team',
  },
];
