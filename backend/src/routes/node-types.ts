import { Response, Router } from "express";
import { db } from "../db/client";
import { nodeTypes } from "../db/schema/nodes";
import { PackageError, uninstallPackage } from "../services/nodes/PackageInstallations";
import { logger } from "../utils/logger";
import { requireAuth } from "../middleware/auth";
import { requireWorkspace, requireWorkspaceRole, type WorkspaceRequest } from "../middleware/workspace";
import { desc, asc, eq, and, or, isNull } from "drizzle-orm";

const router = Router();

router.use(requireAuth, requireWorkspace);
router.use((req, res, next) => {
  const write = !["GET", "HEAD"].includes(req.method);
  if (process.env.NODE_ENV === "production" && (req.path.toLowerCase().startsWith("/debug") ||
      (write && req.method !== "PATCH" && req.method !== "DELETE" && !/^\/templates(?:\/|$)/.test(req.path)))) {
    res.sendStatus(404);
    return;
  }
  if (write) return requireWorkspaceRole(["OWNER", "ADMIN"])(req, res, next);
  next();
});

const own = (req: WorkspaceRequest) => eq(nodeTypes.workspaceId, req.workspace!.workspaceId);
const visible = (req: WorkspaceRequest) => or(isNull(nodeTypes.workspaceId), own(req));

/**
 * GET /api/node-types
 * Get all node types from the database
 */
router.get("/", async (req: WorkspaceRequest, res: Response) => {
  try {
    const { group } = req.query;

    // Fetch node types using Drizzle
    const nodeTypesList = await db.query.nodeTypes.findMany({
      where: visible(req),
      orderBy: [desc(nodeTypes.active), asc(nodeTypes.displayName)],
    });

    // Filter by group if provided (group is stored as JSON array)
    let filteredNodeTypes = nodeTypesList;
    if (group) {
      filteredNodeTypes = nodeTypesList.filter(nt => {
        const groups = (nt.group as any) || [];
        return Array.isArray(groups) && groups.includes(group as string);
      });
    }

    res.json({
      success: true,
      data: filteredNodeTypes,
      count: filteredNodeTypes.length,
    });
  } catch (error) {
    logger.error("Failed to get node types", { error });
    res.status(500).json({
      success: false,
      error: "Failed to get node types",
    });
  }
});

/**
 * GET /api/node-types/:type
 * Get a specific node type by type identifier
 */
router.get("/:type", async (req: WorkspaceRequest, res: Response) => {
  try {
    const { type } = req.params;

    const nodeType = await db.query.nodeTypes.findFirst({
      where: and(eq(nodeTypes.name, type), visible(req)),
    });

    if (!nodeType) {
      return res.status(404).json({
        success: false,
        error: "Node type not found",
      });
    }

    res.json({
      success: true,
      data: nodeType,
    });
  } catch (error) {
    logger.error("Failed to get node type", { error, type: req.params.identifier });
    res.status(500).json({
      success: false,
      error: "Failed to get node type",
    });
  }
});

/**
 * PATCH /api/node-types/:type
 * Update a node type's properties (e.g., active status)
 */
router.patch("/:type", async (req: WorkspaceRequest, res: Response) => {
  try {
    const { type } = req.params;
    if (typeof req.body?.active !== 'boolean') {
      res.status(400).json({ success: false, error: 'Expected active status' })
      return
    }
    const updateData = { active: req.body.active };

    // Log the update request for debugging
    logger.info("Updating node type", { type, updateData });

    const result = await db
      .update(nodeTypes)
      .set({
        ...updateData,
        updatedAt: new Date(),
      })
      .where(and(own(req), eq(nodeTypes.name, type)))
      .returning();

    const nodeType = result[0];
    if (!nodeType) {
      return res.status(404).json({
        success: false,
        error: "Node type not found",
      });
    }

    logger.info("Node type updated successfully", {
      type,
      active: nodeType.active,
    });

    res.json({
      success: true,
      data: nodeType,
      message: "Node type updated successfully",
    });
  } catch (error: any) {
    if (error.code === "P2025") {
      return res.status(404).json({
        success: false,
        error: "Node type not found",
      });
    }

    logger.error("Failed to update node type", {
      error,
      type: req.params.identifier,
      updateData: req.body,
    });
    res.status(500).json({
      success: false,
      error: "Failed to update node type",
    });
  }
});

router.delete("/packages/:packageName", async (req: WorkspaceRequest, res: Response) => {
  try {
    res.json(await uninstallPackage(req.workspace!.workspaceId, req.params.packageName))
  } catch (error) {
    res.status(error instanceof PackageError ? 400 : 500).json({ success: false, error: 'Could not remove workspace package' })
  }
})

/**
 * POST /api/node-types/refresh-custom
 * Refresh and register custom nodes from the custom-nodes directory
 */
router.post("/refresh-custom", async (req: WorkspaceRequest, res: Response) => {
  try {
    // Get the global NodeService instance
    const nodeService = global.nodeService;
    if (!nodeService) {
      return res.status(500).json({
        success: false,
        error: "NodeService not available",
      });
    }

    const result = await nodeService.refreshCustomNodes();

    res.json({
      success: result.success,
      message: result.message,
      data: {
        registered: result.registered,
      },
    });
  } catch (error) {
    logger.error("Failed to refresh custom nodes", { error });
    res.status(500).json({
      success: false,
      error: "Failed to refresh custom nodes",
    });
  }
});

/**
 * POST /api/node-types/reload
 * Reload all nodes (built-in and custom) from filesystem into the in-memory registry
 * This is useful after running registration scripts to sync the registry with the database
 */
router.post("/reload", async (req: WorkspaceRequest, res: Response) => {
  try {
    // Get the global NodeService instance
    const nodeService = global.nodeService;
    if (!nodeService) {
      return res.status(500).json({
        success: false,
        error: "NodeService not available",
      });
    }

    logger.info("Reloading all nodes into registry");
    const result = await nodeService.reloadAllNodes();

    res.json({
      success: result.success,
      message: result.message,
      data: {
        loaded: result.loaded,
      },
    });
  } catch (error) {
    logger.error("Failed to reload nodes", { error });
    res.status(500).json({
      success: false,
      error: "Failed to reload nodes",
    });
  }
});

/**
 * GET /api/node-types/debug/registry
 * Debug endpoint to see what's in the in-memory node registry
 */
router.get("/debug/registry", async (req: WorkspaceRequest, res: Response) => {
  try {
    // Get the global NodeService instance
    const nodeService = global.nodeService;
    if (!nodeService) {
      return res.status(500).json({
        success: false,
        error: "NodeService not available",
      });
    }

    // Access the private nodeRegistry using type assertion
    const registry = (nodeService as any).nodeRegistry as Map<string, any>;
    
    const registryData = {
      size: registry.size,
      nodeTypes: Array.from(registry.keys()).sort(),
      nodes: Array.from(registry.entries()).map(([identifier, definition]) => ({
        identifier,
        displayName: definition.displayName,
        name: definition.name,
        group: definition.group,
        hasExecute: typeof definition.execute === 'function',
      })),
    };

    res.json({
      success: true,
      data: registryData,
    });
  } catch (error) {
    logger.error("Failed to get registry debug info", { error });
    res.status(500).json({
      success: false,
      error: "Failed to get registry debug info",
    });
  }
});

/**
 * GET /api/node-types/groups/list
 * Get all unique groups from node types
 */
router.get("/groups/list", async (req: WorkspaceRequest, res: Response) => {
  try {
    const nodeTypesList = await db.query.nodeTypes.findMany({
      where: visible(req),
      columns: { group: true },
    });

    const allGroups = nodeTypesList.flatMap((nt) => nt.group);
    const uniqueGroups = [...new Set(allGroups)].sort();

    res.json({
      success: true,
      data: uniqueGroups,
      count: uniqueGroups.length,
    });
  } catch (error) {
    logger.error("Failed to get node groups", { error });
    res.status(500).json({
      success: false,
      error: "Failed to get node groups",
    });
  }
});

/**
 * POST /api/node-types/templates
 * Create a new custom node type from selected workflow nodes
 * Note: "templates" endpoint name kept for backward compatibility
 */
router.post("/templates", async (req: WorkspaceRequest, res: Response) => {
  try {
    const {
      type,
      displayName,
      name: _name,
      description,
      icon,
      color,
      group,
      version,
      defaults,
      inputs,
      outputs,
      properties,
      isTemplate,
      templateData,
    } = req.body;

    // Validate required fields
    if (!type || !displayName || !templateData) {
      return res.status(400).json({
        success: false,
        error: "Missing required fields: type, displayName, templateData",
      });
    }

    // Check if custom node with this type already exists
    const existing = await db.query.nodeTypes.findFirst({
      where: and(eq(nodeTypes.name, type), own(req)),
    });

    if (existing) {
      return res.status(409).json({
        success: false,
        error: `Custom node with type '${type}' already exists`,
      });
    }

    // Create the custom node type
    const result = await db
      .insert(nodeTypes)
      .values({
        name: type,
        workspaceId: req.workspace!.workspaceId,
        displayName,
        description: description || "",
        icon: icon || "📦",
        color: color || "#6366f1",
        group: group || ["Custom Nodes"],
        version: version || 1,
        defaults: defaults || {},
        inputs: inputs || ["main"],
        outputs: outputs || ["main"],
        properties: properties || [],
        isTemplate: isTemplate !== undefined ? isTemplate : true,
        templateData: templateData || null,
        active: true,
      })
      .returning();

    const customNode = result[0];

    logger.info("Custom node created successfully", {
      type: customNode.name,
      displayName: customNode.displayName,
      nodesCount: templateData?.nodes?.length || 0,
      connectionsCount: templateData?.connections?.length || 0,
    });

    res.json({
      success: true,
      data: customNode,
      message: "Custom node created successfully",
    });
  } catch (error) {
    logger.error("Failed to create custom node", { error });
    res.status(500).json({
      success: false,
      error: "Failed to create custom node",
    });
  }
});

/**
 * GET /api/node-types/templates
 * Get all custom node types (templates)
 * Note: "templates" endpoint name kept for backward compatibility
 */
router.get("/templates", async (req: WorkspaceRequest, res: Response) => {
  try {
    const customNodes = await db.query.nodeTypes.findMany({
      where: and(own(req), eq(nodeTypes.isTemplate, true)),
      orderBy: asc(nodeTypes.displayName),
    });

    res.json({
      success: true,
      data: customNodes,
      count: customNodes.length,
    });
  } catch (error) {
    logger.error("Failed to get custom nodes", { error });
    res.status(500).json({
      success: false,
      error: "Failed to get custom nodes",
    });
  }
});

/**
 * GET /api/node-types/templates/:type
 * Get a specific template by type
 */
router.get("/templates/:type", async (req: WorkspaceRequest, res: Response) => {
  try {
    const { type } = req.params;

    const template = await db.query.nodeTypes.findFirst({
      where: and(own(req), eq(nodeTypes.name, type), eq(nodeTypes.isTemplate, true)),
    });

    if (!template) {
      return res.status(404).json({
        success: false,
        error: "Template not found",
      });
    }

    res.json({
      success: true,
      data: template,
    });
  } catch (error) {
    logger.error("Failed to get template", { error, type: req.params.identifier });
    res.status(500).json({
      success: false,
      error: "Failed to get template",
    });
  }
});

/**
 * PATCH /api/node-types/templates/:type
 * Update a template
 */
router.patch("/templates/:type", async (req: WorkspaceRequest, res: Response) => {
  try {
    const { type } = req.params;
    const updateData = req.body;

    const result = await db
      .update(nodeTypes)
      .set({
        ...updateData,
        updatedAt: new Date(),
      })
      .where(and(own(req), eq(nodeTypes.name, type), eq(nodeTypes.isTemplate, true)))
      .returning();

    if (result.length === 0) {
      return res.status(404).json({
        success: false,
        error: "Template not found",
      });
    }

    const updatedTemplate = result[0];

    logger.info("Template updated successfully", { type });

    res.json({
      success: true,
      data: updatedTemplate,
      message: "Template updated successfully",
    });
  } catch (error) {
    logger.error("Failed to update template", {
      error,
      type: req.params.identifier,
    });
    res.status(500).json({
      success: false,
      error: "Failed to update template",
    });
  }
});

/**
 * DELETE /api/node-types/templates/:type
 * Delete a template
 */
router.delete("/templates/:type", async (req: WorkspaceRequest, res: Response) => {
  try {
    const { type } = req.params;

    // Check if this is a core node that cannot be deleted
    const coreNodeCheck = await db.query.nodeTypes.findFirst({
      where: and(own(req), eq(nodeTypes.name, type), eq(nodeTypes.isCore, true)),
    });

    if (coreNodeCheck) {
      logger.warn("Attempted to delete core node as template", { type });
      return res.status(403).json({
        success: false,
        error: `Cannot delete core system node: ${type}. Core nodes are essential to the system and cannot be uninstalled.`,
      });
    }

    const result = await db
      .delete(nodeTypes)
      .where(and(own(req), eq(nodeTypes.name, type), eq(nodeTypes.isTemplate, true)))
      .returning();

    if (result.length === 0) {
      return res.status(404).json({
        success: false,
        error: "Template not found",
      });
    }

    logger.info("Template deleted successfully", { type });

    res.json({
      success: true,
      message: "Template deleted successfully",
    });
  } catch (error) {
    logger.error("Failed to delete template", {
      error,
      type: req.params.identifier,
    });
    res.status(500).json({
      success: false,
      error: "Failed to delete template",
    });
  }
});

export { router as nodeTypeRoutes };
