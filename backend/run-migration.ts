/**
 * Run database migration for node versioning
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import pg from 'pg';
import * as dotenv from 'dotenv';

dotenv.config();

const { Client } = pg;

async function runMigration() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/node_drop',
  });

  try {
    console.log('🔌 Connecting to database...');
    await client.connect();
    console.log('✅ Connected!\n');

    // Read migration file
    const migrationPath = join(__dirname, 'src/db/migrations/add-node-versioning.sql');
    const migrationSQL = readFileSync(migrationPath, 'utf-8');

    console.log('📝 Running migration: add-node-versioning.sql\n');
    console.log('Migration SQL:');
    console.log('─'.repeat(60));
    console.log(migrationSQL);
    console.log('─'.repeat(60));
    console.log();

    // Execute migration
    await client.query(migrationSQL);

    console.log('✅ Migration completed successfully!\n');

    // Verify changes
    console.log('🔍 Verifying changes...\n');

    // Check node_packages table exists
    const tableCheck = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_name = 'node_packages'
    `);
    console.log(`✅ node_packages table: ${tableCheck.rows.length > 0 ? 'EXISTS' : 'NOT FOUND'}`);

    // Check new columns
    const columnCheck = await client.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'nodes' 
        AND column_name IN ('package_version', 'package_id')
    `);
    console.log(`✅ New columns in nodes table: ${columnCheck.rows.length} found`);
    columnCheck.rows.forEach(row => {
      console.log(`   - ${row.column_name} (${row.data_type})`);
    });

    // Check composite unique constraint
    const constraintCheck = await client.query(`
      SELECT indexname 
      FROM pg_indexes 
      WHERE tablename = 'nodes' 
        AND indexname = 'nodes_name_workspace_unique'
    `);
    console.log(`✅ Composite unique constraint: ${constraintCheck.rows.length > 0 ? 'EXISTS' : 'NOT FOUND'}`);

    console.log('\n🎉 Migration verification complete!');

  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    await client.end();
    console.log('\n🔌 Database connection closed');
  }
}

runMigration();
