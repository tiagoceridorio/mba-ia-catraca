import pg from 'pg';
import { config } from '../config.js';

// BIGINT (contagens) volta como string no pg; o produto só conta valores pequenos.
pg.types.setTypeParser(20, (value) => Number(value));

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export const pool: Db = new pg.Pool({ connectionString: config.databaseUrl, max: 20 });

/** Roda fn numa transação; desfaz em qualquer erro. */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
