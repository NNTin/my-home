import pg from 'pg';

export async function workerDatabase(
  env: Partial<Record<'DATABASE_URL' | 'STRYKER_MUTATOR_WORKER', string>> = process.env,
): Promise<Record<string, string>> {
  const base = env.DATABASE_URL;
  const worker = env.STRYKER_MUTATOR_WORKER;
  if (!base || worker === undefined) return {};
  if (!/^\d+$/.test(worker)) throw new Error(`STRYKER_MUTATOR_WORKER is a number, not "${worker}"`);
  const url = new URL(base);
  const name = `${url.pathname.slice(1)}_worker_${worker}`;
  if (!/^\w+$/.test(name)) throw new Error(`"${name}" is no database name`);
  const client = new pg.Client({ connectionString: base });
  await client.connect();
  try {
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount === 0) await client.query(`create database "${name}"`);
  } finally {
    await client.end();
  }
  url.pathname = `/${name}`;
  return { DATABASE_URL: url.toString() };
}
