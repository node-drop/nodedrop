import { Request, Response, Router } from "express";
import { requireWorkspaceRole } from "../middleware/workspace";
import { NodeTemplateGenerator } from "../services";
import { logger } from "../utils/logger";

const router = Router();

// Apply authentication middleware to all routes
router.use(requireWorkspaceRole(["OWNER", "ADMIN"]));

/**
 * POST /api/custom-nodes/generate
 * Generate a new custom node package from template
 */
router.post("/generate", async (req: Request, res: Response) => {
  try {
    const {
      name,
      displayName,
      description,
      type,
      author,
      version,
      group,
      includeCredentials,
      includeTests,
      typescript,
      outputPath,
    } = req.body;

    if (!name || !displayName || !description || !type) {
      return res.status(400).json({
        success: false,
        error: "Name, displayName, description, and type are required",
      });
    }

    const templateGenerator = new NodeTemplateGenerator();
    const result = await templateGenerator.generateNodePackage(
      outputPath || process.cwd(),
      {
        name,
        displayName,
        description,
        type,
        author,
        version,
        group: group
          ? group.split(",").map((g: string) => g.trim())
          : undefined,
        includeCredentials,
        includeTests,
        typescript,
      }
    );

    if (result.success) {
      res.json({
        success: true,
        data: result,
        message: "Node package generated successfully",
      });
    } else {
      res.status(400).json({
        success: false,
        error: "Failed to generate package",
        details: result.errors,
      });
    }
  } catch (error) {
    logger.error("Failed to generate package", { error });
    res.status(500).json({
      success: false,
      error: "Failed to generate package",
    });
  }
});

/**
 * POST /api/custom-nodes/generate-zip
 * Generate a new custom node package as a downloadable zip file
 */
router.post("/generate-zip", async (req: Request, res: Response) => {
  try {
    const {
      name,
      displayName,
      description,
      type,
      author,
      version,
      group,
      includeCredentials,
      includeTests,
      typescript,
    } = req.body;

    if (!name || !displayName || !description || !type) {
      return res.status(400).json({
        success: false,
        error: "Name, displayName, description, and type are required",
      });
    }

    const templateGenerator = new NodeTemplateGenerator();
    const result = await templateGenerator.generateNodePackageZip({
      name,
      displayName,
      description,
      type,
      author,
      version,
      group: Array.isArray(group) ? group : group ? [group] : undefined,
      includeCredentials,
      includeTests,
      typescript,
    });

    if (result.success && result.zipBuffer && result.filename) {
      // Set headers for file download
      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${result.filename}"`
      );
      res.setHeader("Content-Length", result.zipBuffer.length);

      // Send the zip file
      res.send(result.zipBuffer);
    } else {
      res.status(400).json({
        success: false,
        error: "Failed to generate package zip",
        details: result.errors,
      });
    }
  } catch (error) {
    logger.error("Failed to generate package zip", { error });
    res.status(500).json({
      success: false,
      error: "Failed to generate package zip",
    });
  }
});

export { router as customNodeRoutes };
