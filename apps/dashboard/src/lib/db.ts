import pg from 'pg';

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  if (!pool) pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  return pool;
}

// Row-level security does not apply to superusers or BYPASSRLS roles. In production
// multi-project mode, refuse to run queries over such a connection instead of silently
// losing the second wall between projects.
let roleChecked: Promise<void> | undefined;
async function assertRlsApplies(client: pg.PoolClient): Promise<void> {
  if (process.env.NODE_ENV !== 'production' || process.env.MULTI_PROJECT !== 'true') return;
  roleChecked ??= client
    .query(`SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`)
    .then(({ rows }) => {
      if (rows[0]?.bypass) {
        throw new Error(
          'The database role bypasses row-level security. In multi-project production mode, connect as the ' +
            'non-privileged signaldoctor_app role (db/init/roles/app_role.sql, docs/MULTI_PROJECT.md).',
        );
      }
    })
    .catch((e) => { roleChecked = undefined; throw e; });
  return roleChecked;
}

// Runs a read in a transaction that first sets app.project_id, so Postgres row-level security
// (db/init/008_row_level_security.sql) only returns rows of the logged-in user's project, even
// if a query's own WHERE clause were wrong.
export async function scopedQuery<R extends pg.QueryResultRow = pg.QueryResultRow>(
  projectId: string,
  sql: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  const client = await getPool().connect();
  try {
    await assertRlsApplies(client);
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.project_id', $1, true)`, [projectId]);
    const result = await client.query<R>(sql, params);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Several statements in one project-scoped transaction (for writes that must land together).
export async function scopedTransaction<T>(projectId: string, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await assertRlsApplies(client);
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.project_id', $1, true)`, [projectId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
