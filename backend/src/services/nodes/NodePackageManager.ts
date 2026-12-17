/**
 * NodePackageManager
 * 
 * Manages physical node packages with version-aware shared storage
 * - Installs packages once, shared by multiple workspaces
 * - Tracks versions separately (slack-node@1.0.0, slack-node@1.2.0)
 * - Automatic cleanup of unused versions
 * - Workspace isolation maintained through database metadata
 */

import { and, eq, sql } from 'drizzle-orm';
import { promises as fs } from 'fs';
import * as path from 'path';
import { db } from '../../db/client';
import { nodePackages } from '../../db/schema/node-packages';
import { nodeTypes } from '../../db/schema/nodes';
import { NodeDefinition } from '../../types/node.types';
import { logger } from '../../utils/logger';
import { NodeService } from './NodeService';

export interface InstallResult {
  success: boolean;
  packageName?: string;
  version?: string;
  nodesInstalled?: number;
  sharedPackage?: boolean; // True if package was already present
  message?: string;
  error?: string;
}

export interface UpgradeResult {
  success: boolean;
  packageName?: string;
  fromVersion?: string;
  toVersion?: string;
  message?: string;
  error?: string;
}

export interface UninstallResult {
  success: boolean;
  message?: string;
  freedSpace?: number; // MB freed if package was deleted
  error?: string;
}

export interface PackageInfo {
  name: string;
  version: string;
  displayName?: string;
  description?: string;
  author?: string;
  nodes?: string[]; // Node names in this package
}

export class NodePackageManager {
  private nodeService: NodeService;
  private customNodesPath: string;

  constructor(nodeService: NodeService, customNodesPath?: string) {
    this.nodeService = nodeService;
    this.customNodesPath =
      customNodesPath || path.join(process.cwd(), 'custom-nodes');
  }

  /**
   * Install a node package for a workspace
   * - Downloads package if not already present (version-specific)
   * - Creates workspace metadata in database
   * - Shares physical code across workspaces using same version
   */
  async installPackageForWorkspace(
    packageName: string,
    version: string,
    workspaceId: string,
    _userId: string
  ): Promise<InstallResult> {
    try {
      logger.info('Installing package for workspace', {
        packageName,
        version,
        workspaceId,
      });

      // Step 1: Check if THIS VERSION already exists physically
      let physicalPackage = await db.query.nodePackages.findFirst({
        where: and(
          eq(nodePackages.name, packageName),
          eq(nodePackages.version, version)
        ),
      });

      let sharedPackage = false;

      if (!physicalPackage) {
        // Step 2: Download and extract THIS VERSION
        const versionedPath = `${packageName}@${version}`;
        const fullPath = path.join(this.customNodesPath, versionedPath);

        logger.info('Downloading new package version', {
          packageName,
          version,
          path: fullPath,
        });

        // TODO: Implement actual download logic
        // For now, we'll assume the package is already in custom-nodes
        // await this.downloadAndExtractPackage(packageName, version, fullPath);

        // Step 3: Register physical package
        const [newPackage] = await db
          .insert(nodePackages)
          .values({
            name: packageName,
            version: version,
            packagePath: versionedPath,
            installCount: 0,
            displayName: packageName,
            description: `${packageName} v${version}`,
          })
          .returning();

        physicalPackage = newPackage;
        logger.info('Registered new package version', {
          packageName,
          version,
          id: physicalPackage.id,
        });
      } else {
        sharedPackage = true;
        logger.info('Package version already exists, reusing', {
          packageName,
          version,
          installCount: physicalPackage.installCount,
        });
      }

      // Step 4: Check if workspace already has this node (any version)
      const existingNode = await db.query.nodeTypes.findFirst({
        where: and(
          eq(nodeTypes.name, packageName),
          eq(nodeTypes.workspaceId, workspaceId)
        ),
      });

      if (existingNode) {
        // Workspace already has this node - this is an UPGRADE/DOWNGRADE
        logger.info('Node already installed, upgrading', {
          packageName,
          fromVersion: existingNode.packageVersion,
          toVersion: version,
        });

        return await this.upgradePackage(
          packageName,
          existingNode.packageVersion || '1.0.0',
          version,
          workspaceId
        );
      }

      // Step 5: Load node definitions from physical package
      // TODO: Implement actual node loading from package
      // For now, we'll create a basic node entry
      const nodeDefinition: Partial<NodeDefinition> = {
        name: packageName,
        displayName: physicalPackage.displayName || packageName,
        description: physicalPackage.description || '',
        group: ['custom'],
        version: 1,
        inputs: ['main'],
        outputs: ['main'],
        properties: [],
      };

      // Step 6: Register node for this workspace (metadata only)
      await db.insert(nodeTypes).values({
        name: packageName,
        workspaceId: workspaceId,
        packageVersion: version,
        packageId: physicalPackage.id,
        isCore: false,
        displayName: nodeDefinition.displayName!,
        description: nodeDefinition.description!,
        group: nodeDefinition.group as string[],
        inputs: nodeDefinition.inputs as string[],
        outputs: nodeDefinition.outputs as string[],
        properties: nodeDefinition.properties as any,
        active: true,
      });

      // Step 7: Update install count
      await db
        .update(nodePackages)
        .set({
          installCount: sql`${nodePackages.installCount} + 1`,
          lastInstalledAt: new Date(),
        })
        .where(eq(nodePackages.id, physicalPackage.id));

      logger.info('Package installed successfully', {
        packageName,
        version,
        workspaceId,
        sharedPackage,
      });

      return {
        success: true,
        packageName: packageName,
        version: version,
        nodesInstalled: 1,
        sharedPackage: sharedPackage,
        message: sharedPackage
          ? `Installed ${packageName}@${version} (reused existing package)`
          : `Installed ${packageName}@${version} (downloaded new package)`,
      };
    } catch (error) {
      logger.error('Failed to install package', {
        error,
        packageName,
        version,
        workspaceId,
      });

      return {
        success: false,
        error:
          error instanceof Error ? error.message : 'Unknown installation error',
      };
    }
  }

  /**
   * Upgrade/downgrade a package to a different version
   */
  async upgradePackage(
    packageName: string,
    fromVersion: string,
    toVersion: string,
    workspaceId: string
  ): Promise<UpgradeResult> {
    try {
      logger.info('Upgrading package', {
        packageName,
        fromVersion,
        toVersion,
        workspaceId,
      });

      // Step 1: Get old package
      const oldPackage = await db.query.nodePackages.findFirst({
        where: and(
          eq(nodePackages.name, packageName),
          eq(nodePackages.version, fromVersion)
        ),
      });

      // Step 2: Get or download new package
      let newPackage = await db.query.nodePackages.findFirst({
        where: and(
          eq(nodePackages.name, packageName),
          eq(nodePackages.version, toVersion)
        ),
      });

      if (!newPackage) {
        // Download new version
        const versionedPath = `${packageName}@${toVersion}`;
        const fullPath = path.join(this.customNodesPath, versionedPath);

        logger.info('Downloading new version for upgrade', {
          packageName,
          toVersion,
          path: fullPath,
        });

        // TODO: Implement actual download
        // await this.downloadAndExtractPackage(packageName, toVersion, fullPath);

        const [pkg] = await db
          .insert(nodePackages)
          .values({
            name: packageName,
            version: toVersion,
            packagePath: versionedPath,
            installCount: 0,
            displayName: packageName,
            description: `${packageName} v${toVersion}`,
          })
          .returning();

        newPackage = pkg;
      }

      // Step 3: Update workspace's node metadata
      await db
        .update(nodeTypes)
        .set({
          packageVersion: toVersion,
          packageId: newPackage.id,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(nodeTypes.name, packageName),
            eq(nodeTypes.workspaceId, workspaceId)
          )
        );

      // Step 4: Update install counts
      if (oldPackage) {
        await db
          .update(nodePackages)
          .set({ installCount: sql`${nodePackages.installCount} - 1` })
          .where(eq(nodePackages.id, oldPackage.id));

        // Check if old version is now unused
        const updatedOldPackage = await db.query.nodePackages.findFirst({
          where: eq(nodePackages.id, oldPackage.id),
        });

        if (updatedOldPackage && updatedOldPackage.installCount === 0) {
          // Cleanup old version
          await this.deletePhysicalPackage(updatedOldPackage.packagePath);
          await db
            .delete(nodePackages)
            .where(eq(nodePackages.id, oldPackage.id));

            logger.info('Deleted unused package version', {
              packageName,
              version: fromVersion,
            });
        }
      }

      await db
        .update(nodePackages)
        .set({
          installCount: sql`${nodePackages.installCount} + 1`,
          lastInstalledAt: new Date(),
        })
        .where(eq(nodePackages.id, newPackage.id));

      logger.info('Package upgraded successfully', {
        packageName,
        fromVersion,
        toVersion,
        workspaceId,
      });

      return {
        success: true,
        packageName: packageName,
        fromVersion: fromVersion,
        toVersion: toVersion,
        message: `Upgraded ${packageName} from ${fromVersion} to ${toVersion}`,
      };
    } catch (error) {
      logger.error('Failed to upgrade package', {
        error,
        packageName,
        fromVersion,
        toVersion,
        workspaceId,
      });

      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown upgrade error',
      };
    }
  }

  /**
   * Uninstall a package from a workspace
   * - Removes workspace metadata
   * - Decrements install count
   * - Deletes physical package if no workspaces use it
   */
  async uninstallPackageFromWorkspace(
    packageName: string,
    workspaceId: string
  ): Promise<UninstallResult> {
    try {
      logger.info('Uninstalling package from workspace', {
        packageName,
        workspaceId,
      });

      // Step 1: Get node info
      const node = await db.query.nodeTypes.findFirst({
        where: and(
          eq(nodeTypes.name, packageName),
          eq(nodeTypes.workspaceId, workspaceId)
        ),
      });

      if (!node) {
        return {
          success: false,
          error: 'Package not installed in this workspace',
        };
      }

      // Step 2: Remove workspace metadata
      await db
        .delete(nodeTypes)
        .where(
          and(
            eq(nodeTypes.name, packageName),
            eq(nodeTypes.workspaceId, workspaceId)
          )
        );

      // Step 3: Update install count
      if (node.packageId) {
        const physicalPackage = await db.query.nodePackages.findFirst({
          where: eq(nodePackages.id, node.packageId),
        });

        if (physicalPackage) {
          await db
            .update(nodePackages)
            .set({ installCount: sql`${nodePackages.installCount} - 1` })
            .where(eq(nodePackages.id, physicalPackage.id));

          // Step 4: Check if package is now unused
          const updatedPackage = await db.query.nodePackages.findFirst({
            where: eq(nodePackages.id, physicalPackage.id),
          });

          if (updatedPackage && updatedPackage.installCount === 0) {
            // Delete physical package
            await this.deletePhysicalPackage(updatedPackage.packagePath);
            await db
              .delete(nodePackages)
              .where(eq(nodePackages.id, physicalPackage.id));

            logger.info('Deleted unused package', {
              packageName,
              version: node.packageVersion,
            });

            return {
              success: true,
              message: `Uninstalled ${packageName} and freed storage (no other workspaces using this version)`,
              freedSpace: 5, // TODO: Calculate actual size
            };
          }
        }
      }

      logger.info('Package uninstalled from workspace', {
        packageName,
        workspaceId,
      });

      return {
        success: true,
        message: `Uninstalled ${packageName} from workspace (package still used by other workspaces)`,
      };
    } catch (error) {
      logger.error('Failed to uninstall package', {
        error,
        packageName,
        workspaceId,
      });

      return {
        success: false,
        error:
          error instanceof Error ? error.message : 'Unknown uninstall error',
      };
    }
  }

  /**
   * Delete physical package files
   */
  private async deletePhysicalPackage(packagePath: string): Promise<void> {
    try {
      const fullPath = path.join(this.customNodesPath, packagePath);
      await fs.rm(fullPath, { recursive: true, force: true });
      logger.info('Deleted physical package files', { packagePath });
    } catch (error) {
      logger.error('Failed to delete physical package', { error, packagePath });
      // Don't throw - database cleanup is more important
    }
  }

  /**
   * Cleanup unused package versions
   * Run this periodically (e.g., daily cron job)
   */
  async cleanupUnusedPackages(): Promise<{
    deleted: number;
    freedSpace: number;
  }> {
    try {
      logger.info('Starting cleanup of unused packages');

      const unusedPackages = await db.query.nodePackages.findMany({
        where: eq(nodePackages.installCount, 0),
      });

      let deleted = 0;
      let freedSpace = 0;

      for (const pkg of unusedPackages) {
        try {
          await this.deletePhysicalPackage(pkg.packagePath);
          await db.delete(nodePackages).where(eq(nodePackages.id, pkg.id));

          deleted++;
          freedSpace += 5; // TODO: Calculate actual size

          logger.info('Cleaned up unused package', {
            name: pkg.name,
            version: pkg.version,
          });
        } catch (error) {
          logger.error('Failed to cleanup package', {
            error,
            packageId: pkg.id,
          });
        }
      }

      logger.info('Cleanup completed', { deleted, freedSpace });

      return { deleted, freedSpace };
    } catch (error) {
      logger.error('Failed to cleanup unused packages', { error });
      return { deleted: 0, freedSpace: 0 };
    }
  }

  /**
   * Get all available versions of a package
   */
  async getPackageVersions(packageName: string): Promise<PackageInfo[]> {
    try {
      const packages = await db.query.nodePackages.findMany({
        where: eq(nodePackages.name, packageName),
      });

      return packages.map((pkg) => ({
        name: pkg.name,
        version: pkg.version,
        displayName: pkg.displayName || undefined,
        description: pkg.description || undefined,
        author: pkg.author || undefined,
      }));
    } catch (error) {
      logger.error('Failed to get package versions', { error, packageName });
      return [];
    }
  }

  /**
   * Get package info for a specific version
   */
  async getPackageInfo(
    packageName: string,
    version: string
  ): Promise<PackageInfo | null> {
    try {
      const pkg = await db.query.nodePackages.findFirst({
        where: and(
          eq(nodePackages.name, packageName),
          eq(nodePackages.version, version)
        ),
      });

      if (!pkg) return null;

      return {
        name: pkg.name,
        version: pkg.version,
        displayName: pkg.displayName || undefined,
        description: pkg.description || undefined,
        author: pkg.author || undefined,
      };
    } catch (error) {
      logger.error('Failed to get package info', {
        error,
        packageName,
        version,
      });
      return null;
    }
  }
}
