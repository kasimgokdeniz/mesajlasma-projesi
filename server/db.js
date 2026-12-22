import pg from 'pg';

export function createPool({ test = false } = {}) {
  if (!test && process.env.DATABASE_URL) {
    return new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 15000,
      max: 5,
    });
  }
  const database = test ? process.env.TEST_PGDATABASE : process.env.PGDATABASE;
  if (!database || (test && database === process.env.PGDATABASE)) {
    throw new Error('Ayrı veritabanı yapılandırması gerekli.');
  }
  return new pg.Pool({ database, connectionTimeoutMillis: 5000 });
}
