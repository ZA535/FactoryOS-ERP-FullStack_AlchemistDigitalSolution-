import pg from 'pg';
import { config } from './config';

// Return NUMERIC and BIGINT (counts, sums) as JS numbers, DATE as 'YYYY-MM-DD' strings.
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', (err) => {
  console.error('[db] idle client error', err.message);
});

/** Anything that can run a query: the pool or a transaction client. */
export type Db = Pick<pg.PoolClient, 'query'>;

export async function query<T = any>(text: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  const result = await db.query(text, params as any[]);
  return result.rows as T[];
}

export async function one<T = any>(text: string, params: unknown[] = [], db: Db = pool): Promise<T | null> {
  const rows = await query<T>(text, params, db);
  return rows[0] ?? null;
}

export async function withTx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Tiny WHERE-clause builder. Use `?` as the placeholder in each condition;
 * it is replaced with the next positional parameter ($1, $2, …).
 */
export class Where {
  private parts: string[] = [];
  readonly params: unknown[] = [];

  add(condition: string, ...values: unknown[]): this {
    let sql = condition;
    for (const value of values) {
      this.params.push(value);
      sql = sql.replace('?', `$${this.params.length}`);
    }
    this.parts.push(`(${sql})`);
    return this;
  }

  /** Add only when the value is defined (and not an empty string). */
  maybe(condition: string, value: unknown): this {
    if (value !== undefined && value !== null && value !== '') this.add(condition, value);
    return this;
  }

  /** Reserve a parameter slot (for LIMIT/OFFSET etc.) and return its placeholder. */
  param(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  get sql(): string {
    return this.parts.length ? `WHERE ${this.parts.join(' AND ')}` : '';
  }
}
