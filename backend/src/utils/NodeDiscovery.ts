import { pathToFileURL } from "node:url";
import * as fs from "fs";
import * as path from "path";
import { NodeDefinition } from "../types/node.types";
import { logger } from "./logger";

export interface NodeInfo {
  name: string;
  path: string;
  definition: NodeDefinition;
}

/**
 * Auto-discovery utility for nodes
 * Scans the nodes directory and automatically loads all available nodes
 */
export class NodeDiscovery {
  private nodesDir: string;

  constructor(nodesDir?: string) {
    if (nodesDir) {
      this.nodesDir = nodesDir;
    } else {
      // In production (dist/), look for nodes in dist/nodes
      // In development (src/), look for nodes in src/nodes
      const defaultPath = path.join(__dirname, "..", "nodes");

      // Check if we're running from dist/ (production)
      if (__dirname.includes("dist")) {
        this.nodesDir = defaultPath; // This will be dist/nodes
      } else {
        this.nodesDir = defaultPath; // This will be src/nodes
      }
    }


  }

  /**
   * Discover all node directories
   * Returns a list of directories that contain node definitions
   */
  async discoverNodeDirectories(): Promise<string[]> {
    const directories: string[] = [];

    try {
      // Check if nodes directory exists
      if (!fs.existsSync(this.nodesDir)) {
        return directories;
      }

      const items = await fs.promises.readdir(this.nodesDir, {
        withFileTypes: true,
      });

      for (const item of items) {
        if (item.isDirectory()) {
          const dirPath = path.join(this.nodesDir, item.name);

          // Check if directory contains node files
          if (await this.isValidNodeDirectory(dirPath)) {
            directories.push(item.name);
          }
        }
      }
    } catch (error) {
      logger.error("Error discovering node directories", { error });
    }

    return directories;
  }

  /**
   * Check if a directory is a valid node directory
   */
  private async isValidNodeDirectory(dirPath: string): Promise<boolean> {
    try {
      const files = await fs.promises.readdir(dirPath);

      // Check for index files or node files in both TS and JS formats
      return files.some(
        (file) =>
          file === "index.ts" ||
          file === "index.js" ||
          file.endsWith(".node.ts") ||
          file.endsWith(".node.js")
      );
    } catch {
      return false;
    }
  }

  /**
   * Load all nodes from discovered directories
   */
  async loadAllNodes(): Promise<NodeInfo[]> {
    const nodeInfos: NodeInfo[] = [];
    const directories = await this.discoverNodeDirectories();

    for (const dirName of directories) {
      try {
        const nodePath = path.join(this.nodesDir, dirName);
        const nodeModule = await this.loadNodeFromDirectory(nodePath);

        if (nodeModule) {
          // Extract all exported node definitions
          const nodeDefinitions = this.extractNodeDefinitions(nodeModule);

          for (const definition of nodeDefinitions) {
            nodeInfos.push({
              name: dirName,
              path: nodePath,
              definition,
            });
          }
        }
      } catch (error) {
        logger.warn(`Failed to load node from directory ${dirName}`, { error });
      }
    }

    return nodeInfos;
  }

  /**
   * Load a node module from a directory
   */
  private async loadNodeFromDirectory(dirPath: string): Promise<any> {
    try {
      const files = await fs.promises.readdir(dirPath);
      const candidates = ["index.js", "index.ts", ...files.filter(file =>
        file.endsWith(".node.ts") || file.endsWith(".node.js")
      )];
      for (const file of candidates) {
        if (!files.includes(file)) continue;
        try {
          const filename = path.resolve(dirPath, file);
          if (file.endsWith(".js")) {
            delete require.cache[require.resolve(filename)];
            return require(filename);
          }
          return await import(pathToFileURL(filename).href);
        } catch (error) {
          logger.warn("Cannot load node module", { file, error });
        }
      }
    } catch (error) {
      logger.error(`Error loading node from ${dirPath}`, { error });
    }

    return null;
  }


  /**
   * Extract node definitions from a module
   */
  private extractNodeDefinitions(nodeModule: any): NodeDefinition[] {
    const definitions: NodeDefinition[] = [];

    // First, check if the module itself is a node definition (for module.exports = NodeDefinition)
    if (this.isNodeDefinition(nodeModule)) {
      definitions.push(nodeModule);
      return definitions;
    }

    // Then check for named exports
    for (const key in nodeModule) {
      const exported = nodeModule[key];

      // Check if this looks like a node definition
      if (this.isNodeDefinition(exported)) {
        definitions.push(exported);
      }
    }

    return definitions;
  }

  /**
   * Check if an object is a node definition
   */
  private isNodeDefinition(obj: any): obj is NodeDefinition {
    return (
      obj &&
      typeof obj === "object" &&
      typeof obj.displayName === "string" &&
      typeof obj.name === "string" &&
      Array.isArray(obj.inputs) &&
      Array.isArray(obj.outputs)
    );
  }

  /**
   * Get all available node definitions as a flat array
   */
  async getAllNodeDefinitions(): Promise<NodeDefinition[]> {
    const nodeInfos = await this.loadAllNodes();
    
    // Also load nodes from custom-nodes directory
    const customNodeInfos = await this.loadCustomNodes();
    
    const allNodeInfos = [...nodeInfos, ...customNodeInfos];
    return allNodeInfos.map((info) => info.definition);
  }

  /**
   * Load nodes from custom-nodes directory
   */
  async loadCustomNodes(): Promise<NodeInfo[]> {
    if (global.nodeLoader) return global.nodeLoader.getCatalog().flatMap(pkg =>
      pkg.definitions.map(definition => ({ name: definition.name, path: pkg.path, definition })))
    const { officialRoot, packageDirectories, readManifest, definitions, checkDistribution } =
      await import('../services/nodes/OfficialCatalog')
    const hashes = await checkDistribution(officialRoot)
    const result: NodeInfo[] = []
    for (const dir of await packageDirectories(officialRoot)) {
      if (!hashes.has(path.basename(dir))) throw Error('Unlisted package ' + dir)
      const manifest = await readManifest(dir)
      for (const definition of definitions(dir, manifest)) result.push({ name: definition.name, path: dir, definition })
    }
    return result
  }

  async loadNodeFromFile(filePath: string): Promise<any> {
    try {
      // Clear require cache to ensure fresh load
      const resolvedPath = require.resolve(filePath);
      delete require.cache[resolvedPath];
      
      const nodeModule = require(filePath);
      return nodeModule;
    } catch (error) {
      logger.warn(`Failed to require node file ${filePath}`, { error });
      
      // Try with dynamic import as fallback for ES modules
      try {
        const fileUrl = pathToFileURL(filePath).href;
        const nodeModule = await import(fileUrl + `?t=${Date.now()}`); // Add timestamp to bypass cache
        return nodeModule;
      } catch (importError) {
        logger.warn(`Failed to import node file ${filePath}`, { error: importError });
        return null;
      }
    }
  }

  /**
   * Get node definitions grouped by directory
   */
  async getNodesByDirectory(): Promise<Record<string, NodeDefinition[]>> {
    const nodeInfos = await this.loadAllNodes();
    const grouped: Record<string, NodeDefinition[]> = {};

    for (const info of nodeInfos) {
      if (!grouped[info.name]) {
        grouped[info.name] = [];
      }
      grouped[info.name].push(info.definition);
    }

    return grouped;
  }
}

// Export a default instance
export const nodeDiscovery = new NodeDiscovery();
