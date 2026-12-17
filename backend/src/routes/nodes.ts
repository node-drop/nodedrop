import { Response, Router } from "express";
import fs from "fs";
import path from "path";
import { AuthenticatedRequest, requireAuth } from "../middleware/auth";
import { queueRequired } from "../config/execution";
import { getExecutionQueueService } from "../services/execution/ExecutionQueueService";
import { WorkspaceRequest, requireWorkspace, requireWorkspaceRole } from "../middleware/workspace";
import { asyncHandler } from "../middleware/errorHandler";
import { validateQuery } from "../middleware/validation";
import { ApiResponse, NodeQuerySchema } from "../types/api";


// Use lazy initialization to get the global nodeService when needed
const getNodeService = () => {
  if (!global.nodeService) {
    throw new Error(
      "NodeService not initialized. Make sure the server is properly started."
    );
  }
  return global.nodeService;
};

const router = Router();

/**
 * @swagger
 * /nodes:
 *   get:
 *     summary: List available node types
 *     description: Retrieve a paginated list of node types available to the workspace
 *     tags: [Nodes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - $ref: '#/components/parameters/page'
 *       - $ref: '#/components/parameters/limit'
 *       - name: category
 *         in: query
 *         description: Filter by node category
 *         schema:
 *           type: string
 *       - name: search
 *         in: query
 *         description: Search nodes by name or description
 *         schema:
 *           type: string
 *       - name: sortBy
 *         in: query
 *         description: Field to sort by
 *         schema:
 *           type: string
 *           default: displayName
 *       - name: sortOrder
 *         in: query
 *         description: Sort order
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *           default: asc
 *     responses:
 *       200:
 *         description: List of node types
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/NodeType'
 *                 pagination:
 *                   $ref: '#/components/schemas/PaginationMeta'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/",
  requireAuth,
  requireWorkspace,
  validateQuery(NodeQuerySchema),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const {
      page = 1,
      limit = 50,
      category,
      search,
      sortBy = "displayName",
      sortOrder = "asc",
    } = req.query as any;

    // Extract workspace from middleware
    const workspaceId = req.workspace?.workspaceId;

    // Get nodes filtered by workspace (core + workspace-specific)
    let nodeTypes = await getNodeService().getNodeTypes({ workspaceId });

    // Filter by category
    if (category) {
      nodeTypes = nodeTypes.filter((node) => node.group.includes(category));
    }

    // Filter by search term
    if (search) {
      const searchLower = search.toLowerCase();
      nodeTypes = nodeTypes.filter(
        (node) =>
          node.displayName.toLowerCase().includes(searchLower) ||
          node.description.toLowerCase().includes(searchLower) ||
          node.name.toLowerCase().includes(searchLower)
      );
    }

    // Sort nodes
    nodeTypes.sort((a, b) => {
      const aValue = (a as any)[sortBy] || "";
      const bValue = (b as any)[sortBy] || "";

      if (sortOrder === "desc") {
        return bValue.localeCompare(aValue);
      }
      return aValue.localeCompare(bValue);
    });

    // Paginate
    const total = nodeTypes.length;
    const skip = (page - 1) * limit;
    const paginatedNodes = nodeTypes.slice(skip, skip + limit);

    const response: ApiResponse = {
      success: true,
      data: paginatedNodes,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };

    res.json(response);
  })
);

/**
 * @swagger
 * /nodes/categories:
 *   get:
 *     summary: Get node categories
 *     description: Retrieve all available node categories with counts
 *     tags: [Nodes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *     responses:
 *       200:
 *         description: List of node categories
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       name:
 *                         type: string
 *                       displayName:
 *                         type: string
 *                       count:
 *                         type: integer
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 */
router.get(
  "/categories",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const workspaceId = req.workspace?.workspaceId;
    
    // Get nodes filtered by workspace
    const nodeTypes = await getNodeService().getNodeTypes({ workspaceId });
    
    const categories = Array.from(
      new Set(nodeTypes.flatMap((node) => node.group))
    ).sort();

    const response: ApiResponse = {
      success: true,
      data: categories.map((category) => ({
        name: category,
        displayName: category.charAt(0).toUpperCase() + category.slice(1),
        count: nodeTypes.filter((node) => node.group.includes(category)).length,
      })),
    };

    res.json(response);
  })
);

/**
 * @swagger
 * /nodes/{type}/icon:
 *   get:
 *     summary: Get node icon
 *     description: Retrieve the icon file for a specific node type
 *     tags: [Nodes]
 *     parameters:
 *       - name: type
 *         in: path
 *         required: true
 *         description: Node type identifier
 *         schema:
 *           type: string
 *           example: slack-message
 *     responses:
 *       200:
 *         description: Node icon (SVG)
 *         content:
 *           image/svg+xml:
 *             schema:
 *               type: string
 *               format: binary
 *       404:
 *         description: Icon not found
 */
router.get(
  "/:type/icon",
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const { type } = req.params;

    // Validate node type to prevent path traversal attacks
    if (!type || !/^[a-zA-Z0-9-_]+$/.test(type)) {
      return res.status(400).json({ error: "Invalid node type" });
    }

    try {
      // Get the node schema to find its icon path
      const nodeSchema = await getNodeService().getNodeSchema(type);

      if (!nodeSchema || !nodeSchema.icon) {
        return res.status(404).json({ error: "Icon not found" });
      }

      // Check if icon is a file reference (e.g., "file:postgres.svg")
      if (!nodeSchema.icon.startsWith("file:")) {
        return res.status(400).json({ error: "Icon is not a file reference" });
      }

      // Extract filename from icon reference
      const iconFileName = nodeSchema.icon.replace("file:", "");

      // Find the node's directory in custom-nodes
      // __dirname is /app/backend/dist/routes, so ../../custom-nodes = /app/backend/custom-nodes
      const customNodesDir = path.join(__dirname, "../../official-nodes");

      // Extract base folder name from node type (e.g., "slack-message" -> "slack")
      // This handles cases where node names have suffixes like -tool, -message, -trigger
      const baseFolder = type.split('-')[0];

      // Look for the icon file in the node's directory
      // The structure is: custom-nodes/{node-package}/nodes/{icon-file}
      // Also check credentials folder: custom-nodes/{node-package}/credentials/{icon-file}
      const possiblePaths = [
        // Try the base folder name first (e.g., "slack" for "slack-message")
        path.join(customNodesDir, baseFolder, "nodes", iconFileName),
        path.join(customNodesDir, baseFolder, "credentials", iconFileName),
        path.join(customNodesDir, baseFolder, iconFileName),
        // Try the full node type as directory name
        path.join(customNodesDir, type, "nodes", iconFileName),
        path.join(customNodesDir, type, "credentials", iconFileName),
        path.join(customNodesDir, type, iconFileName),
        // Try without hyphens
        path.join(customNodesDir, type.replace(/-/g, ""), "nodes", iconFileName),
        path.join(customNodesDir, type.replace(/-/g, ""), "credentials", iconFileName),
      ];

      let iconPath: string | null = null;
      
      // First try the direct paths
      for (const possiblePath of possiblePaths) {
        if (fs.existsSync(possiblePath)) {
          iconPath = possiblePath;
          break;
        }
      }

      // If not found, search all custom-nodes packages
      if (!iconPath && fs.existsSync(customNodesDir)) {
        const packages = fs.readdirSync(customNodesDir, { withFileTypes: true });
        for (const pkg of packages) {
          if (pkg.isDirectory()) {
            const pkgNodeIconPath = path.join(customNodesDir, pkg.name, "nodes", iconFileName);
            const pkgCredIconPath = path.join(customNodesDir, pkg.name, "credentials", iconFileName);
            if (fs.existsSync(pkgNodeIconPath)) {
              iconPath = pkgNodeIconPath;
              break;
            }
            if (fs.existsSync(pkgCredIconPath)) {
              iconPath = pkgCredIconPath;
              break;
            }
          }
        }
      }

      if (!iconPath) {
        return res.status(404).json({
          error: "Icon file not found",
          searched: possiblePaths,
        });
      }

      // Set appropriate content type for SVG
      res.setHeader("Content-Type", "image/svg+xml");
      res.setHeader("Cache-Control", "public, max-age=86400"); // Cache for 1 day
      //res.setHeader("Cross-Origin-Resource-Policy", "cross-origin"); // Allow cross-origin loading

      // Send the file
      res.sendFile(iconPath);
    } catch (error) {
      console.error("Error serving icon:", error);
      res.status(500).json({ error: "Failed to serve icon" });
    }
  })
);

/**
 * @swagger
 * /nodes/{type}:
 *   get:
 *     summary: Get node type details
 *     description: Retrieve detailed schema and configuration for a specific node type
 *     tags: [Nodes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: type
 *         in: path
 *         required: true
 *         description: Node type identifier
 *         schema:
 *           type: string
 *           example: http-request
 *     responses:
 *       200:
 *         description: Node type details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/NodeSchema'
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Access denied to this node type
 *       404:
 *         description: Node type not found
 */
router.get(
  "/:type",
  requireAuth,
  requireWorkspace,
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { type } = req.params;
    const workspaceId = req.workspace?.workspaceId;

    // Check if node is accessible to this workspace
    const hasAccess = await getNodeService().canAccessNode(type, workspaceId);
    
    if (!hasAccess) {
      const response: ApiResponse = {
        success: false,
        error: {
          code: "NODE_ACCESS_DENIED",
          message: "Access denied to this node type",
        },
      };
      return res.status(403).json(response);
    }

    const nodeSchema = await getNodeService().getNodeSchema(type, workspaceId);

    if (!nodeSchema) {
      const response: ApiResponse = {
        success: false,
        error: {
          code: "NODE_TYPE_NOT_FOUND",
          message: "Node type not found",
        },
      };
      return res.status(404).json(response);
    }

    const response: ApiResponse = {
      success: true,
      data: nodeSchema,
    };

    res.json(response);
  })
);

/**
 * @swagger
 * /nodes/{type}/execute:
 *   post:
 *     summary: Test node execution
 *     description: Execute a node with test parameters to verify functionality
 *     tags: [Nodes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: type
 *         in: path
 *         required: true
 *         description: Node type identifier
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               parameters:
 *                 type: object
 *                 description: Node parameters
 *                 additionalProperties: true
 *               inputData:
 *                 type: object
 *                 description: Input data for the node
 *                 properties:
 *                   main:
 *                     type: array
 *                     items:
 *                       type: array
 *               credentials:
 *                 type: object
 *                 description: Credentials for the node
 *                 additionalProperties: true
 *           example:
 *             parameters:
 *               url: https://api.example.com/data
 *               method: GET
 *             inputData:
 *               main: [[]]
 *     responses:
 *       200:
 *         description: Node execution result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *       400:
 *         description: Execution error
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Access denied to this node type
 */
router.post(
  "/:type/execute",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { type } = req.params;
    const workspaceId = req.workspace?.workspaceId;
    
    // Check if node is accessible to this workspace
    const hasAccess = await getNodeService().canAccessNode(type, workspaceId);
    
    if (!hasAccess) {
      const response: ApiResponse = {
        success: false,
        error: {
          code: "NODE_ACCESS_DENIED",
          message: "Access denied to this node type",
        },
      };
      return res.status(403).json(response);
    }

    const {
      parameters = {},
      inputData = { main: [[]] },
      credentials = {},
    } = req.body;

    if (!workspaceId) return res.status(403).json({ success: false });
    if (!credentials || typeof credentials !== "object" || Array.isArray(credentials) ||
        Object.values(credentials).some(id => typeof id !== "string" || !id.trim())) {
      return res.status(400).json({ success: false, error: {
        code: "INVALID_CREDENTIALS", message: "Expected credential IDs",
      } });
    }
    let result;
    if (queueRequired()) {
      try {
        result = await getExecutionQueueService().previewNode(req.user!.id, workspaceId, type, parameters, inputData, credentials);
      } catch {
        return res.status(503).json({ success: false, error: {
          code: "PREVIEW_UNAVAILABLE", message: "Could not confirm the worker result. Check for side effects before retrying.",
        } });
      }
    } else {
      result = await getNodeService().executeNode(type, parameters, inputData, credentials, undefined, req.user!.id, { workspaceId });
    }

    const response: ApiResponse = {
      success: result.success,
      data: result.success ? result.data : undefined,
      error: result.error
        ? {
          code: "NODE_EXECUTION_ERROR",
          message: result.error.message,
        }
        : undefined,
    };

    if (!result.success) {
      return res.status(400).json(response);
    }

    res.json(response);
  })
);

/**
 * @swagger
 * /nodes/{type}/load-options:
 *   post:
 *     summary: Load dynamic options
 *     description: Load dynamic options for a node field (e.g., dropdown values from API)
 *     tags: [Nodes]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/workspaceId'
 *       - name: type
 *         in: path
 *         required: true
 *         description: Node type identifier
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - method
 *             properties:
 *               method:
 *                 type: string
 *                 description: Load options method name
 *                 example: getChannels
 *               parameters:
 *                 type: object
 *                 description: Node parameters
 *                 additionalProperties: true
 *               credentials:
 *                 type: object
 *                 description: Credentials for the node
 *                 additionalProperties: true
 *     responses:
 *       200:
 *         description: Dynamic options loaded
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       name:
 *                         type: string
 *                       value:
 *                         type: string
 *       400:
 *         description: Load options error
 *       401:
 *         $ref: '#/components/responses/UnauthorizedError'
 *       403:
 *         description: Access denied to this node type
 */
router.post(
  "/:type/load-options",
  requireAuth,
  requireWorkspace,
  requireWorkspaceRole(["OWNER", "ADMIN", "MEMBER"]),
  asyncHandler(async (req: WorkspaceRequest, res: Response) => {
    const { type } = req.params;
    const workspaceId = req.workspace?.workspaceId;
    
    // Check if node is accessible to this workspace
    const hasAccess = await getNodeService().canAccessNode(type, workspaceId);
    
    if (!hasAccess) {
      const response: ApiResponse = {
        success: false,
        error: {
          code: "NODE_ACCESS_DENIED",
          message: "Access denied to this node type",
        },
      };
      return res.status(403).json(response);
    }

    const { method, parameters = {}, credentials = {} } = req.body;

    if (!method) {
      const response: ApiResponse = {
        success: false,
        error: {
          code: "MISSING_METHOD",
          message: "loadOptions method name is required",
        },
      };
      return res.status(400).json(response);
    }

    const result = await getNodeService().loadNodeOptions(
      req.params.type,
      method,
      parameters,
      credentials,
      { userId: req.user!.id, workspaceId: req.workspace!.workspaceId }
    );

    const response: ApiResponse = {
      success: result.success,
      data: result.success ? result.data : undefined,
      error: result.error
        ? {
          code: "LOAD_OPTIONS_ERROR",
          message: result.error.message,
        }
        : undefined,
    };

    if (!result.success) {
      return res.status(400).json(response);
    }

    res.json(response);
  })
);

export { router as nodeRoutes };
