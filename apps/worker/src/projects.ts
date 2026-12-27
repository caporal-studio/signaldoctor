// Which projects the periodic jobs (sweep, evaluations, retention) run for.
// Single-project mode keeps the original PROJECT_ID; multi-project mode asks the database.
export async function projectsToRun(
  listActive: () => Promise<string[]>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  if (env.MULTI_PROJECT === 'true') return listActive();
  return [env.PROJECT_ID ?? 'project_local'];
}

// Runs one job per project, isolating failures so one tenant's error never stops the others.
export async function forEachProject<T>(
  projectIds: string[],
  job: (projectId: string) => Promise<T>,
  onError: (projectId: string, err: Error) => void,
): Promise<T[]> {
  const results: T[] = [];
  for (const id of projectIds) {
    try {
      results.push(await job(id));
    } catch (err) {
      onError(id, err as Error);
    }
  }
  return results;
}
