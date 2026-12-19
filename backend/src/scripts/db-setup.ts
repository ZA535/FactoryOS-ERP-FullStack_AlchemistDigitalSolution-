/**
 * Apply the schema and/or load demo data into the database in DATABASE_URL.
 *
 *   npm run db:setup    schema + seed   (fresh database)
 *   npm run db:schema   schema only     (safe to re-run)
 *   npm run db:seed     seed only       (WIPES all FactoryOS data, then loads demo data)
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

async function main() {
  const args = new Set(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (see backend/.env.example)');
  const ssl = (process.env.DATABASE_SSL ?? 'true').toLowerCase() === 'true' ? { rejectUnauthorized: false } : undefined;
  const client = new pg.Client({ connectionString: url, ssl });
  await client.connect();
  const dir = resolve(__dirname, '../../../supabase');
  try {
    if (args.has('--schema')) {
      await client.query(readFileSync(resolve(dir, 'schema.sql'), 'utf8'));
      console.log('✔ schema applied');
    }
    if (args.has('--seed')) {
      await client.query(readFileSync(resolve(dir, 'seed.sql'), 'utf8'));
      const { rows } = await client.query('select role, count(*)::int as n from users group by role order by role');
      console.log('✔ demo data loaded:', rows.map((r) => `${r.role}=${r.n}`).join(', '));
      console.log('  All demo accounts use the password: Factory@123');
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('✖', err.message);
  process.exit(1);
});
