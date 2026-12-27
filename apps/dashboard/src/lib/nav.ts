export type NavItem = { href: string; label: string };
export type NavGroup = NavItem[];

export const NAV_GROUPS: NavGroup[] = [
  [{ href: '/incidents', label: 'Incidents' }],
  [
    { href: '/reconciliation', label: 'Reconciliation' },
    { href: '/volume', label: 'Volume' },
    { href: '/destinations', label: 'Destinations' },
    { href: '/field-health', label: 'Field Health' },
  ],
  [
    { href: '/events', label: 'Events' },
    { href: '/discovered', label: 'Discovered' },
  ],
  [
    { href: '/install', label: 'Install' },
    { href: '/plan', label: 'Tracking plan' },
    { href: '/alerts', label: 'Alerts' },
  ],
];

export function isActive(pathname: string, href: string): boolean {
  if (href === '/incidents' && pathname === '/') return true;
  return pathname === href;
}
