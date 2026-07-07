// 0.1 single-project auth: a static token maps to the seeded project.
// Task 10 (docker) wires COLLECTOR_TOKEN + PROJECT_ID env vars.
export function resolveProject(token: string | undefined): string | null {
  const expected = process.env.COLLECTOR_TOKEN ?? 'local-dev-token';
  const projectId = process.env.PROJECT_ID ?? 'project_local';
  if (!token || token !== expected) return null;
  return projectId;
}
