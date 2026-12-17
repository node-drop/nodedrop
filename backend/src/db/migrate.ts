// @ts-nocheck
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import path from 'path';
import fs from 'fs';
import { logger } from '../utils/logger';
import { db } from './client';

/**
 * Migration status interface
 */
export interface MigrationStatus {
  name: string;
  hash: string;
  applied: boolean;
  appliedAt?: Date;
}

/**
 * Migration result interface
 */
export interface MigrationResult {
  success: boolean;
  message: string;
  migrationsApplied?: string[];
  error?: string;
}

/**
 * Apply all pending migrations
 * This function reads the migrations directory and applies any pending migrations
 */
export async function applyMigrations(): Promise<MigrationResult> {
  try {
    logger.info('Starting database migrations...');

    const migrationsPath = path.join(__dirname, 'migrations');

    // Verify migrations directory exists
    if (!fs.existsSync(migrationsPath)) {
      logger.warn('Migrations directory does not exist:', migrationsPath);
      return {
        success: false,
        message: 'Migrations directory not found',
        error: `Directory not found: ${migrationsPath}`,
      };
    }

    // Both fresh installs and databases created before embeddings need these
    // prerequisites. Preserve an existing installation's ID generator.
    await db.execute(sql`
      DO $setup$
      BEGIN
        IF to_regprocedure('public.cuid()') IS NULL THEN
          CREATE FUNCTION public.cuid() RETURNS text LANGUAGE sql VOLATILE
            AS 'SELECT ''c'' || replace(gen_random_uuid()::text, ''-'', '''')';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
          CREATE EXTENSION vector;
        END IF;
      EXCEPTION WHEN insufficient_privilege OR undefined_file OR feature_not_supported THEN
        RAISE EXCEPTION 'Provision pgvector, enable vector and grant schema creation permissions before migrating. %', SQLERRM;
      END $setup$
    `);
    const result = await migrate(db, {
      migrationsFolder: migrationsPath,
    });

    logger.info('Database migrations completed successfully');

    return {
      success: true,
      message: 'All pending migrations applied successfully',
      migrationsApplied: result,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Migration failed:', errorMessage);

    return {
      success: false,
      message: 'Failed to apply migrations',
      error: errorMessage,
    };
  }
}

function migrationJournal(): Array<{ tag: string; when: number }> {
  const root = path.join(__dirname, "migrations");
  const { entries } = JSON.parse(fs.readFileSync(path.join(root, "meta", "_journal.json"), "utf8"));
  for (const [i, entry] of entries.entries()) {
    if (entry.idx !== i || !Number.isSafeInteger(entry.when) || (i && entry.when <= entries[i - 1].when)
      || !fs.existsSync(path.join(root, entry.tag + ".sql"))) {
      throw new Error("Missing or out-of-order migration at index " + i);
    }
  }
  if (!entries.length) throw new Error("Empty migration journal");
  return entries;
}

// Auxiliary SQL scripts in the same directory are not Drizzle migrations.
export async function getMigrationFiles(): Promise<string[]> {
  return migrationJournal().map(entry => entry.tag + ".sql");
}

export async function getMigrationStatus(): Promise<MigrationStatus[]> {
  const journal = migrationJournal();
  const result = await db.execute(sql`
    SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at
  `);
  // Drizzle stores journal timestamps, not filenames. The original staging
  // retry and template automation entries can coexist with canonical replays.
  const legacy = new Map([[1766759615642, "0005_execution_retry"], [1766759615643, "0006_automation"]]);
  return result.rows.map(row => {
    const timestamp = Number(row.created_at);
    const entry = journal.find(item => item.when === timestamp);
    return {
      name: entry?.tag ?? legacy.get(timestamp) ?? "unknown",
      hash: String(row.hash),
      applied: true,
      appliedAt: new Date(timestamp),
    };
  });
}

/**
 * Verify migration integrity by comparing applied migrations with migration files
 */
export async function verifyMigrations(): Promise<{
  valid: boolean;
  appliedCount: number;
  fileCount: number;
  message: string;
}> {
  try {
    const appliedMigrations = await getMigrationStatus();
    const migrationFiles = await getMigrationFiles();

    const names = new Set(appliedMigrations.map(item => item.name + ".sql"));
    const appliedCount = migrationFiles.filter(file => names.has(file)).length;
    const fileCount = migrationFiles.length;
    const allApplied = appliedCount === fileCount && !names.has("unknown.sql");
    const message = allApplied
      ? `All ${fileCount} journal migrations have been applied`
      : `Migration history differs from the journal (${appliedCount} of ${fileCount} matched)`;

    return {
      valid: allApplied,
      appliedCount,
      fileCount,
      message,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Migration verification failed:', errorMessage);

    return {
      valid: false,
      appliedCount: 0,
      fileCount: 0,
      message: `Verification failed: ${errorMessage}`,
    };
  }
}

/**
 * Rollback capability for development
 * WARNING: This is for development only and should not be used in production
 * This function drops all tables and resets the database schema
 */
export async function rollbackMigrations(): Promise<MigrationResult> {
  // Prevent rollback in production
  if (process.env.NODE_ENV === 'production') {
    const message = 'Rollback is not allowed in production environment';
    logger.error(message);
    return {
      success: false,
      message,
      error: 'Production environment detected',
    };
  }

  try {
    logger.warn('Starting database rollback (development only)...');

    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
    });

    try {
      // Get all tables
      const tablesResult = await pool.query(`
        SELECT tablename FROM pg_tables 
        WHERE schemaname = 'public' 
        AND tablename != '__drizzle_migrations'
      `);

      const tables = tablesResult.rows.map((row) => row.tablename);

      if (tables.length === 0) {
        logger.info('No tables to drop');
        return {
          success: true,
          message: 'No tables to drop',
        };
      }

      // Drop all tables
      for (const table of tables) {
        await pool.query(`DROP TABLE IF EXISTS "${table}" CASCADE`);
        logger.info(`Dropped table: ${table}`);
      }

      // Clear migrations table
      await pool.query(`DELETE FROM __drizzle_migrations`);
      logger.info('Cleared migration history');

      logger.warn('Database rollback completed');

      return {
        success: true,
        message: `Successfully rolled back ${tables.length} tables`,
      };
    } finally {
      await pool.end();
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Rollback failed:', errorMessage);

    return {
      success: false,
      message: 'Failed to rollback database',
      error: errorMessage,
    };
  }
}

/**
 * Initialize database - apply migrations if needed
 * This is typically called on application startup
 */
export async function initializeDatabase(): Promise<MigrationResult> {
  try {
    logger.info('Initializing database...');

    // Check current migration status
    const status = await verifyMigrations();
    logger.info(`Current migration status: ${status.message}`);

    // Apply any pending migrations
    if (status.appliedCount < status.fileCount) {
      logger.info('Pending migrations detected, applying...');
      return await applyMigrations();
    }

    logger.info('Database is up to date');
    return {
      success: true,
      message: 'Database is already up to date',
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Database initialization failed:', errorMessage);

    return {
      success: false,
      message: 'Failed to initialize database',
      error: errorMessage,
    };
  }
}

