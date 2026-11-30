import { GROUPS, MODULES, type Level, type ModuleKey } from './modules';

export type NavItem = { href: string; label: string; icon: string; module?: ModuleKey; level?: Level; roles?: string[]; ownerOnly?: boolean; home?: boolean };
export type NavGroup = { title: string; items: NavItem[] };

/** Sidebar structure: every module (shown when the user has view access) plus the self-service portals (shown by role). */
export const NAV: NavGroup[] = [
  { title: 'Home', items: [{ href: '/home', label: 'My Home', icon: 'home', home: true }] },
  { title: 'Owner', items: [{ href: '/owner', label: 'Owner console', icon: 'owner', ownerOnly: true }] },
  ...GROUPS.map((g) => ({
    title: g,
    items: MODULES.filter((m) => m.group === g).flatMap((m): NavItem[] => [
      { href: m.href, label: m.label, icon: m.key, module: m.key },
      // adding leads by hand lives on its own page, for people who can edit Enquiries (not telecallers)
      ...(m.key === 'enquiries' ? [
        { href: '/enquiries/new', label: 'Add Student', icon: 'students', module: m.key, level: 'edit' as const },
        { href: '/campaigns', label: 'Send Campaign', icon: 'communication', module: m.key, level: 'edit' as const },
      ] : []),
    ]),
  })),
  {
    title: 'My Portal',
    items: [
      { href: '/portal/student', label: 'Student Portal', icon: 'portal', roles: ['student'] },
      { href: '/portal/faculty', label: 'Faculty Portal', icon: 'portal', roles: ['faculty'] },
      { href: '/portal/parent', label: 'Parent Portal', icon: 'portal', roles: ['parent'] },
    ],
  },
];
