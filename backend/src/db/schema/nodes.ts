import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  json,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  vector,
} from 'drizzle-orm/pg-core';
import { workspaces } from './workspace';
import { nodePackages } from './node-packages';

/**
 * NodeTypes table - stores node type definitions
 * Includes both core system nodes and custom workspace-specific nodes
 * Each node type defines inputs, outputs, properties, and credential requirements
 * 
 * Multi-tenant: Same node name can exist in multiple workspaces
 * Uniqueness: (name, workspace_id) composite key
 */
export const nodeTypes = pgTable(
  'nodes',
  {
    id: text('id').primaryKey().default(sql`cuid()`),
    
    // Node identifier (not unique alone - see composite unique constraint below)
    name: text('name').notNull(),
    
    // Display information
    displayName: text('display_name').notNull(),
    description: text('description').notNull(),
    
    // Organization
    group: text('group').array().default(sql`ARRAY[]::text[]`),
    version: integer('version').default(1),
    
    // Node configuration
    defaults: json('defaults').default({}),
    inputs: text('inputs').array().default(sql`ARRAY[]::text[]`),
    outputs: text('outputs').array().default(sql`ARRAY[]::text[]`),
    inputsConfig: json('inputs_config'), // Configuration for input positioning
    properties: json('properties').default([]),
    
    // Credentials configuration
    credentials: json('credentials'), // Credential type definitions
    credentialSelector: json('credential_selector'), // Unified credential selector configuration
    
    // Appearance
    icon: text('icon'),
    color: text('color'),
    style: json('style'), // Custom node styles (width, height, etc.)
    outputComponent: text('output_component'), // Custom output component identifier
    
    // Status and flags
    active: boolean('active').default(true),
    isCore: boolean('is_core').default(false), // Core system nodes cannot be deleted
    isTemplate: boolean('is_template').default(false), // Template nodes
    templateData: json('template_data'), // Template structure (nodes and connections)
    
    // Execution control
    category: text('category'), // 'service' or 'tool'
    
    // Workspace association (NULL = global/system node)
    workspaceId: text('workspace_id'),
    
    // Package version tracking for custom nodes (semantic version string)
    packageVersion: text('package_version').default('1.0.0'),
    packageId: text('package_id').references(() => nodePackages.id), // References node_packages.id
    
    // AI Embedding for semantic search (pgvector)
    // Using 384 dimensions for gte-small model (local, free, fast)
    embedding: vector('embedding', { dimensions: 384 }),

    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => ({
    // Composite unique constraint: same node name can exist in different workspaces
    // This allows: ('slack-node', 'workspace-a'), ('slack-node', 'workspace-b')
    nameWorkspaceUnique: uniqueIndex('nodes_name_workspace_unique').on(
      table.name,
      table.workspaceId
    ),
    globalNameUnique: uniqueIndex('nodes_global_name_unique').on(table.name).where(sql`${table.workspaceId} IS NULL`),
    workspaceIdIdx: index('nodes_workspace_id_idx').on(table.workspaceId),
    isCoreIdx: index('nodes_is_core_idx').on(table.isCore),
    packageIdIdx: index('nodes_package_id_idx').on(table.packageId),
    // Note: HNSW index for vector should be created via raw SQL migration:
    // CREATE INDEX nodes_embedding_idx ON nodes USING hnsw (embedding vector_cosine_ops);
  })
);

/**
 * Relations for nodeTypes table
 */
export const nodeTypesRelations = relations(nodeTypes, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [nodeTypes.workspaceId],
    references: [workspaces.id],
  }),
  package: one(nodePackages, {
    fields: [nodeTypes.packageId],
    references: [nodePackages.id],
  }),
}));
