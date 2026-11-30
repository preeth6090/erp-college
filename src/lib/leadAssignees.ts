import 'server-only';
import { db } from '@/lib/db';

/** Active staff a lead can be allotted to: administrators, plus anyone whose role can edit Enquiries (BDEs, admission officers). */
export function assignableUsers() {
  return db.user.findMany({
    where: {
      status: 'Active',
      OR: [
        { role: { slug: 'super_admin' } },
        { role: { rolePermissions: { some: { permission: { slug: 'enquiries:edit' } } } } },
      ],
    },
    select: { id: true, name: true, role: { select: { slug: true, name: true } } },
    orderBy: { name: 'asc' },
  });
}
