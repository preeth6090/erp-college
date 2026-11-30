import 'server-only';
import { db } from '@/lib/db';

/** Active staff a lead can be allotted to: administrators, telecallers, and anyone whose role can edit Enquiries (BDEs, admission officers). */
export function assignableUsers() {
  return db.user.findMany({
    where: {
      status: 'Active',
      OR: [
        { role: { slug: { in: ['super_admin', 'telecaller'] } } },
        { role: { rolePermissions: { some: { permission: { slug: 'enquiries:edit' } } } } },
      ],
    },
    select: { id: true, name: true, role: { select: { slug: true, name: true } } },
    orderBy: { name: 'asc' },
  });
}
