/**
 * Startup Module
 * 
 * Handles all initialization tasks that run when the server starts:
 * - Loading nodes into memory
 * - Registering new nodes to database
 * - Generating embeddings for nodes (background)
 */

import { and, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../db/client";
import { nodeTypes } from "../db/schema/nodes";
import { NodeEmbeddingService } from "../modules/ai/services/NodeEmbeddingService";
import { NodeLoader, NodeService } from "../services";
import { nodeDiscovery } from "../utils/NodeDiscovery";
import { logger } from "../utils/logger";

/**
 * Initialize node systems - loads nodes, registers to DB, generates embeddings
 */
export async function initializeNodeSystems(
  nodeService: NodeService,
  nodeLoader: NodeLoader
): Promise<void> {
  try {
    // Step 1: Load built-in nodes into memory (for execution)
    await nodeService.loadBuiltInNodes();

    // Step 2: Load custom nodes
    await nodeLoader.initialize();

    const totalNodes = await nodeService.getNodeTypes();
    logger.info(`✅ Loaded ${totalNodes.length} nodes into memory`);

    // Step 3: Register new and upgraded core definitions
    logger.info(`📝 Checking for new nodes to register...`);
    await registerNewNodes(nodeService);

    // Step 4: Generate embeddings in background (non-blocking)
    if (process.env.GENERATE_NODE_EMBEDDINGS !== "false") generateMissingEmbeddings(nodeService);
  } catch (error) {
    logger.error("❌ Failed to initialize node systems", { error });
    throw error;
  }
}

/**
 * Register missing nodes and newer versions of existing core nodes
 * Uses batch query for efficiency
 * All built-in nodes are marked as core
 * 
 * With composite unique key (name, workspace_id), we check for core nodes
 * where workspace_id IS NULL
 */
async function registerNewNodes(nodeService: NodeService): Promise<void> {
  const nodeDefinitions = (await nodeDiscovery.loadAllNodes()).map(n => n.definition);
  
  if (nodeDefinitions.length === 0) throw new Error("No built-in nodes discovered");

  // Get all existing CORE node names (workspace_id IS NULL)
  const nodeNames = nodeDefinitions.map(n => n.name);
  const existingNodes = await db
    .select({ name: nodeTypes.name, version: nodeTypes.version, core: nodeTypes.isCore })
    .from(nodeTypes)
    .where(
      and(inArray(nodeTypes.name, nodeNames), isNull(nodeTypes.workspaceId))
    );
  
  const installed = new Map(existingNodes.map(node => [node.name, node]));
  const newNodes = nodeDefinitions.filter(node => {
    const current = installed.get(node.name);
    return !current || (current.core && node.version > (current.version ?? 1));
  });
  
  if (newNodes.length === 0) {
    logger.info(`✅ All ${nodeDefinitions.length} core nodes already in database`);
    return;
  }

  logger.info(`📝 Registering ${newNodes.length} new or updated core nodes...`);
  
  let registered = 0;
  for (const node of newNodes) {
    // Mark all built-in nodes as core (isCore = true)
    // No workspace context (options = undefined) means workspace_id = NULL
    const result = await nodeService.registerNode(node, true);
    if (!result.success) throw new Error("Registration failed for built-in node " + node.name);
    registered++;
  }

  logger.info(`✅ Registered ${registered} new or updated core nodes to database`);
}

/**
 * Generate embeddings for nodes that don't have them
 * Runs in background - doesn't block server startup
 * 
 * Note: With composite unique key, we generate embeddings for all nodes
 * (both core and workspace-specific) that don't have embeddings yet
 */
function generateMissingEmbeddings(nodeService: NodeService): void {
  // Fire and forget - run entirely in background
  (async () => {
    try {
      const nodesNeedingEmbeddings = await db
        .select()
        .from(nodeTypes)
        .where(sql`${nodeTypes.active} = true AND ${nodeTypes.embedding} IS NULL`);

      if (nodesNeedingEmbeddings.length === 0) {
        return;
      }

      logger.info(`🧠 Generating embeddings for ${nodesNeedingEmbeddings.length} nodes (background)...`);

      const embeddingService = NodeEmbeddingService.getInstance();
      let indexed = 0;

      for (const node of nodesNeedingEmbeddings) {
        try {
          const fullDefinition = nodeService.getNodeDefinitionSync(node.name);

          const nodeData = fullDefinition
            ? {
                id: fullDefinition.name,
                name: fullDefinition.name,
                displayName: fullDefinition.displayName,
                description: fullDefinition.description,
                group: fullDefinition.group,
                keywords: fullDefinition.keywords,
                ai: fullDefinition.ai,
                properties:
                  typeof fullDefinition.properties === "function"
                    ? fullDefinition.properties()
                    : fullDefinition.properties,
              }
            : {
                id: node.name,
                name: node.name,
                displayName: node.displayName,
                description: node.description,
                group: node.group || [],
              };

          const success = await embeddingService.indexNode(nodeData);
          if (success) indexed++;
        } catch (err) {
          logger.warn(`Failed to index ${node.name}`, { error: err });
        }
      }

      logger.info(`✅ Generated ${indexed} embeddings`);
    } catch (error) {
      logger.error("Failed to generate embeddings", { error });
    }
  })();
}
