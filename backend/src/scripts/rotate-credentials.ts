import { Client, type QueryResult } from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { credentialKey, decryptCredential, encryptCredential } from '../utils/credentialCipher';

async function rotate() {
  const mode = process.argv[2];
  if (!['--check', '--apply'].includes(mode) || !process.env.DATABASE_URL) {
    throw new Error('Set DATABASE_URL and choose --check or --apply');
  }
  const current = credentialKey(process.env.CREDENTIAL_ENCRYPTION_KEY);
  const next = credentialKey(process.env.NEXT_CREDENTIAL_ENCRYPTION_KEY);
  if (current.equals(next) || process.env.NEXT_CREDENTIAL_ENCRYPTION_KEY?.toLowerCase() ===
      process.env.BETTER_AUTH_SECRET?.toLowerCase()) throw new Error('Choose a distinct key');

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query('LOCK TABLE credentials IN EXCLUSIVE MODE');
    let count = 0;
    let last: string | null = null;
    // Process bounded batches under one lock so failures roll back every row.
    for (;;) {
      const result: QueryResult<{ id: string; data: string }> = await client.query(
        'SELECT id, data FROM credentials WHERE ($1::text IS NULL OR id > $1) ORDER BY id LIMIT 100', [last]);
      if (!result.rows.length) break;
      for (const row of result.rows) {
        const data = decryptCredential(row.data, current);
        let encoded = encryptCredential(data, next);
        if (mode === '--apply') {
          const updated = await client.query<{ data: string }>(
            'UPDATE credentials SET data=$1 WHERE id=$2 RETURNING data', [encoded, row.id]);
          encoded = updated.rows[0].data;
        }
        if (!isDeepStrictEqual(decryptCredential(encoded, next), data)) throw new Error('Verification failed');
        last = row.id;
        count++;
      }
    }
    await client.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
    console.log(mode === '--apply' ? 'Rotated credentials' : 'Checked credentials', count);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

rotate().catch(() => {
  // A database error can contain a parameter or a full row. Never print it.
  console.error('Credential rotation failed. Check database access, both keys and credential integrity before restarting.');
  process.exitCode = 1;
});
