import { headers } from 'next/headers';
import { PROJECT_HEADER } from './auth.js';

// The project of the current request, set by middleware after authentication.
// Fails closed: without it, no page queries any data.
export async function currentProjectId(): Promise<string> {
  const id = (await headers()).get(PROJECT_HEADER);
  if (!id) throw new Error('No project in request context; is the dashboard middleware running?');
  return id;
}
