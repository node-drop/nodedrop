import { relations, sql } from 'drizzle-orm';
import {
  index,
  integer,
  json,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { nodeTypes } from './nodes';

/**
 * NodePackages table - tracks physical node packages on disk
 * Each version of a package is stored separately
 * Multiple workspaces can share the same physical package
 * 
 * Example:
 * - slack-node@1.0.0 → custom-nodes/slack-node@1.0.0/ (used by 60 workspaces)
 * - slack-node@1.2.0 → custom-nodes/slack-node@1.2.0/ (used by 30 workspaces)
 * - slack-node@2.0.0 → custom-nodes/slack-node@2.0.0/ (used by 10 workspaces)
 */
export const nodePackages = pgTable(
  'node_packages',
  {
    id: text('id').primaryKey().default(sql`cuid()`),
    
    // Package identifier
    name: text('name').notNull(), // e.g., 'slack-node'
    version: text('version').notNull(), // e.g., '1.2.0'
    
    // Physical storage location
    packagePath: text('package_path').notNull(), // e.g., 'custom-nodes/slack-node@1.2.0'
    
    // Package metadata
    displayName: text('display_name'),
    description: text('description'),
    author: text('author'),
    
    // Installation tracking
    installCount: integer('install_count').default(0), // How many workspaces use this version
    firstInstalledAt: timestamp('first_installed_at').defaultNow(),
    lastInstalledAt: timestamp('last_installed_at').defaultNow(),
    
    // Package information
    packageJson: json('package_json'), // Full package.json content
    checksum: text('checksum'), // SHA256 checksum for integrity verification
    
    // Timestamps
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => ({
    // Composite unique: same name + version can only exist once
    nameVersionUnique: uniqueIndex('node_packages_name_version_unique').on(
      table.name,
      table.version
    ),
    nameIdx: index('node_packages_name_idx').on(table.name),
    packagePathIdx: index('node_packages_package_path_idx').on(table.packagePath),
    installCountIdx: index('node_packages_install_count_idx').on(table.installCount),
  })
);

/**
 * Relations for nodePackages table
 */
export const nodePackagesRelations = relations(nodePackages, ({ many }) => ({
  nodes: many(nodeTypes),
}));
