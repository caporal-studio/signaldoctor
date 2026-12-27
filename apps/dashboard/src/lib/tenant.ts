import { headers } from 'next/headers';
import { PROJECT_HEADER, ROLE_HEADER, USER_HEADER, hasRole, type Role } from './auth.js';

// The project of the current request, set by middleware after authentication.
// Fails closed: without it, no page queries any data.
export async function currentProjectId(): Promise<string> {
  const id = (await headers()).get(PROJECT_HEADER);
  if (!id) throw new Error('No project in request context; is the dashboard middleware running?');
  return id;
}

// The role of the current user, set by middleware (never by the client: middleware overwrites it).
export async function currentRole(): Promise<Role> {
  const role = (await headers()).get(ROLE_HEADER);
  return hasRole(role, 'viewer') ? (role as Role) : 'viewer';
}

// Throws unless the current user has at least `needed`. Server actions call this before writing.
export async function requireRole(needed: Role): Promise<{ projectId: string; role: Role }> {
  const role = await currentRole();
  if (!hasRole(role, needed)) throw new Error(`This action needs the ${needed} role.`);
  return { projectId: await currentProjectId(), role };
}

// Who is acting, for audit trails (set by middleware; 'local' without a login).
export async function currentUser(): Promise<string> {
  return (await headers()).get(USER_HEADER) ?? 'local';
}
