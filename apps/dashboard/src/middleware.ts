import { NextResponse, type NextRequest } from 'next/server';
import { decideAccess, PROJECT_HEADER, ROLE_HEADER, USER_HEADER } from './lib/auth.js';

export async function middleware(req: NextRequest) {
  const decision = await decideAccess(req.headers.get('authorization'), {
    DASHBOARD_USERS: process.env.DASHBOARD_USERS,
    DASHBOARD_AUTH: process.env.DASHBOARD_AUTH,
    PROJECT_ID: process.env.PROJECT_ID,
    NODE_ENV: process.env.NODE_ENV,
  });
  if (!decision.allow) {
    const headers: Record<string, string> = {};
    if (decision.status === 401) headers['WWW-Authenticate'] = 'Basic realm="SignalDoctor", charset="UTF-8"';
    return new NextResponse(decision.message, { status: decision.status, headers });
  }
  // Always overwrite: a project header sent by the client must never select the tenant.
  const forwarded = new Headers(req.headers);
  forwarded.set(PROJECT_HEADER, decision.projectId);
  forwarded.set(ROLE_HEADER, decision.role);
  forwarded.set(USER_HEADER, decision.username ?? 'local');
  return NextResponse.next({ request: { headers: forwarded } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
