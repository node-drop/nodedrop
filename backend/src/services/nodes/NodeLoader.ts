import { FSWatcher, watch } from "chokidar";
import { promises as fs } from "fs";
import * as path from "path";
import { logger } from "../../utils/logger";
import type { ICredentialService } from "../CredentialService.factory";
import { checkDistribution, definitions, exportOf, officialRoot, packageDirectories, readManifest, type LoadedPackage } from "./OfficialCatalog";
import { NodeService } from "./NodeService";

export interface NodePackageInfo {
  name: string;
  version: string;
  description: string;
  author?: string;
  keywords?: string[];
  main: string;
  nodes: string[];
  credentials?: string[];
  oauthProviders?: string[];
}

export interface NodeLoadResult {
  success: boolean;
  nodeType?: string;
  errors?: string[];
  warnings?: string[];
}

export interface NodeCompilationResult {
  success: boolean;
  compiledPath?: string;
  errors?: string[];
  warnings?: string[];
}

export interface NodePackageValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  packageInfo?: NodePackageInfo;
}

export class NodeLoader {
  private readonly catalog = new Map<string, LoadedPackage>()
  private readonly watchers = new Map<string, FSWatcher>()
  private readonly hotReloadEnabled = process.env.NODE_ENV === 'development'
  private hashes = new Map<string, string>()

  constructor(
    private readonly nodeService: NodeService,
    private readonly credentialService: Pick<ICredentialService, 'registerCredentialType'>,
    private readonly customNodesPath: string = officialRoot
  ) {}

  async initialize(): Promise<void> {
    if (this.customNodesPath === officialRoot) this.hashes = await checkDistribution(officialRoot)
    const failures: string[] = []
    for (const dir of await packageDirectories(this.customNodesPath)) {
      const result = await this.loadNodePackage(dir)
      if (!result.success) failures.push(path.basename(dir) + ': ' + result.errors?.join(', '))
    }
    if (failures.length) throw Error('Failed to initialize official packages: ' + failures.join('; '))
  }

  getCatalog() { return Array.from(this.catalog.values()) }
  getLoadedPackages() { return this.getCatalog().map(p => p.manifest) }

  async validateNodePackage(packagePath: string): Promise<NodePackageValidationResult> {
    try {
      return { valid: true, packageInfo: await readManifest(packagePath), errors: [], warnings: [] }
    } catch (error) {
      return { valid: false, errors: [String(error)], warnings: [] }
    }
  }

  async loadNodePackage(packagePath: string): Promise<NodeLoadResult> {
    try {
      const dir = path.resolve(packagePath)
      const id = path.basename(dir)
      if (path.dirname(dir) !== path.resolve(this.customNodesPath) || (await fs.lstat(dir)).isSymbolicLink())
        throw Error('Package is outside the configured node catalog')
      if (this.customNodesPath === officialRoot && !this.hashes.has(id)) throw Error('Unlisted official package')
      if (process.env.NODE_ENV === 'production' && (this.customNodesPath !== officialRoot ||
        !(await packageDirectories(officialRoot)).includes(dir))) throw Error('Package unavailable in production')
      const manifest = await readManifest(dir)
      const previous = this.catalog.get(manifest.name)
      if (previous && previous.path !== dir) throw Error('Duplicate package name: ' + manifest.name)
      if (this.getCatalog().some(pkg => pkg.path === dir && pkg.manifest.name !== manifest.name))
        throw Error('Reload cannot change the package name')

      // Validate the entire candidate before replacing a live package.
      // A node may import separate operation, property and transport modules.
      if (previous) {
        for (const file of Object.keys(require.cache)) {
          if (file.startsWith(dir + path.sep)) delete require.cache[file]
        }
      }
      const nodes = definitions(dir, manifest)
      for (const node of nodes) {
        const validation = this.nodeService.validateNodeDefinition(node)
        if (!validation.valid) throw Error(node.name + ': ' + validation.errors.map(e => e.message).join(', '))
        if (this.getCatalog().some(p => p !== previous && p.definitions.some(n => n.name === node.name)))
          throw Error('Duplicate node type: ' + node.name)
      }
      const credentials = manifest.credentials.map(file => exportOf(path.join(dir, file)))
      const providers = manifest.oauthProviders.map(file => exportOf(path.join(dir, file)))
      for (const credential of credentials) {
        if (!credential.name || !credential.displayName || !Array.isArray(credential.properties))
          throw Error('Invalid credentials for ' + manifest.name)
      }
      for (const provider of providers) {
        if (!provider.name || !provider.getAuthorizationUrl || !provider.exchangeCodeForTokens)
          throw Error('Invalid OAuth provider for ' + manifest.name)
      }
      const pkg: LoadedPackage = { id, path: dir, manifest, definitions: nodes, checksum: this.hashes.get(id) ?? '' }
      if (this.customNodesPath === officialRoot) {
        this.nodeService.bindPackage(pkg)
      } else {
        // Explicit local developer packages use the legacy registration interface.
        const registered: string[] = []
        try {
          for (const node of nodes) {
            const result = await this.nodeService.registerNode(node)
            if (!result.success) throw Error(result.errors?.join(', ') || 'Registration failed')
            registered.push(node.name)
          }
          for (const node of previous?.definitions ?? [])
            if (!registered.includes(node.name)) await this.nodeService.unregisterNode(node.name)
        } catch (error) {
          for (const name of registered)
            if (!previous?.definitions.some(n => n.name === name)) await this.nodeService.unregisterNode(name)
          for (const node of previous?.definitions ?? []) await this.nodeService.registerNode(node)
          throw error
        }
      }
      for (const credential of credentials) this.credentialService.registerCredentialType(credential)
      for (const provider of providers) require('../../oauth').oauthProviderRegistry.register(provider)
      this.catalog.set(manifest.name, pkg)
      if (this.hotReloadEnabled && !this.watchers.has(manifest.name))
        await this.setupHotReload(dir, manifest.name)
      return { success: true, nodeType: manifest.name, warnings: [] }
    } catch (error) {
      return { success: false, errors: [error instanceof Error ? error.message : String(error)] }
    }
  }

  async unloadNodePackage(name: string) {
    const pkg = this.catalog.get(name)
    if (!pkg) throw Error('Package not found: ' + name)
    if (this.customNodesPath === officialRoot) this.nodeService.unbindPackage(pkg)
    else for (const node of pkg.definitions) await this.nodeService.unregisterNode(node.name)
    await this.watchers.get(name)?.close()
    this.watchers.delete(name)
    this.catalog.delete(name)
  }

  async reloadNodePackage(name: string): Promise<NodeLoadResult> {
    const pkg = this.catalog.get(name)
    if (!pkg) return { success: false, errors: ['Unknown package: ' + name] }
    if (this.customNodesPath === officialRoot) {
      try { this.hashes = await checkDistribution(officialRoot) }
      catch (error) { return { success: false, errors: [String(error)] } }
    }
    return this.loadNodePackage(pkg.path)
  }

  async compileNodePackage(
    packagePath: string
  ): Promise<NodeCompilationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      // Check if TypeScript files exist
      const hasTypeScript = await this.hasTypeScriptFiles(packagePath);

      if (!hasTypeScript) {
        // No compilation needed
        return {
          success: true,
          warnings: ["No TypeScript files found, skipping compilation"],
        };
      }

      // Check if TypeScript is available
      try {
        require.resolve("typescript");
      } catch {
        errors.push("TypeScript is required for compilation but not found");
        return { success: false, errors };
      }

      // Check for tsconfig.json
      const tsconfigPath = path.join(packagePath, "tsconfig.json");
      const tsconfigExists = await this.fileExists(tsconfigPath);

      if (!tsconfigExists) {
        warnings.push(
          "tsconfig.json not found, using default TypeScript configuration"
        );
      }

      // Compile TypeScript files
      const typescript = require("typescript");
      const configPath = tsconfigExists ? tsconfigPath : undefined;

      // Read TypeScript config
      const configFile = typescript.readConfigFile(
        configPath || "tsconfig.json",
        typescript.sys.readFile
      );
      const compilerOptions = typescript.parseJsonConfigFileContent(
        configFile.config || {},
        typescript.sys,
        packagePath
      );

      // Set default options if no config
      if (!tsconfigExists) {
        compilerOptions.options = {
          ...compilerOptions.options,
          target: typescript.ScriptTarget.ES2020,
          module: typescript.ModuleKind.CommonJS,
          outDir: path.join(packagePath, "dist"),
          rootDir: packagePath,
          strict: true,
          esModuleInterop: true,
          skipLibCheck: true,
          forceConsistentCasingInFileNames: true,
        };
      }

      // Get TypeScript files
      const tsFiles = await this.getTypeScriptFiles(packagePath);

      // Create TypeScript program
      const program = typescript.createProgram(
        tsFiles,
        compilerOptions.options
      );

      // Emit compiled files
      const emitResult = program.emit();

      // Check for compilation errors
      const allDiagnostics = typescript
        .getPreEmitDiagnostics(program)
        .concat(emitResult.diagnostics);

      for (const diagnostic of allDiagnostics) {
        const message = typescript.flattenDiagnosticMessageText(
          diagnostic.messageText,
          "\n"
        );

        if (diagnostic.category === typescript.DiagnosticCategory.Error) {
          errors.push(`TypeScript Error: ${message}`);
        } else if (
          diagnostic.category === typescript.DiagnosticCategory.Warning
        ) {
          warnings.push(`TypeScript Warning: ${message}`);
        }
      }

      if (errors.length > 0) {
        return { success: false, errors, warnings };
      }

      const compiledPath =
        compilerOptions.options.outDir || path.join(packagePath, "dist");

      return {
        success: true,
        compiledPath,
        warnings,
      };
    } catch (error) {
      errors.push(
        `Compilation failed: ${
          error instanceof Error ? error.message : "Unknown error"
        }`
      );
      return { success: false, errors, warnings };
    }
  }

  private async setupHotReload(
    packagePath: string,
    packageName: string
  ): Promise<void> {
    if (!this.hotReloadEnabled) {
      return;
    }

    try {
      // Close existing watcher if any
      const existingWatcher = this.watchers.get(packageName);
      if (existingWatcher) {
        await existingWatcher.close();
      }

      // Create new watcher
      const watcher = watch(packagePath, {
        ignored: /(^|[/\\])\../, // ignore dotfiles
        persistent: true,
        ignoreInitial: true,
      });

      // Wait until sync finishes replacing modules and the checksum file.
      let pending: ReturnType<typeof setTimeout> | undefined;
      const reload = async (filePath: string) => {
        logger.info("Node file changed, reloading package", {
          packageName,
          filePath,
        });

        try {
          const result = await this.reloadNodePackage(packageName);
          if (!result.success) throw Error(result.errors?.join(", "));
          logger.info("Package reloaded successfully", { packageName });
        } catch (error) {
          logger.error("Failed to reload package after file change", {
            error,
            packageName,
            filePath,
          });
        }
      };
      watcher.on("all", (event, filePath) => {
        if (!["add", "change", "unlink"].includes(event)) return;
        clearTimeout(pending);
        pending = setTimeout(() => {
          if (this.watchers.get(packageName) === watcher) void reload(filePath);
        }, 250);
      });

      watcher.on("error", (error) => {
        logger.error("File watcher error", { error, packageName });
      });

      // Store watcher
      this.watchers.set(packageName, watcher);

      // Hot reload enabled silently
    } catch (error) {
      logger.error("Failed to set up hot reload", {
        error,
        packageName,
        packagePath,
      });
    }
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Check if package has TypeScript files
   */
  private async hasTypeScriptFiles(packagePath: string): Promise<boolean> {
    try {
      const files = await this.getTypeScriptFiles(packagePath);
      return files.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Get all TypeScript files in a package
   */
  private async getTypeScriptFiles(packagePath: string): Promise<string[]> {
    const tsFiles: string[] = [];

    const scanDirectory = async (dirPath: string): Promise<void> => {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);

        if (
          entry.isDirectory() &&
          entry.name !== "node_modules" &&
          entry.name !== "dist"
        ) {
          await scanDirectory(fullPath);
        } else if (entry.isFile() && entry.name.endsWith(".ts")) {
          tsFiles.push(fullPath);
        }
      }
    };

    await scanDirectory(packagePath);
    return tsFiles;
  }

  /**
   * Cleanup resources
   */
  async cleanup(): Promise<void> {
    try {
      // Close all watchers
      for (const [packageName, watcher] of this.watchers) {
        try {
          await watcher.close();
          logger.info("Closed file watcher", { packageName });
        } catch (error) {
          logger.error("Failed to close file watcher", { error, packageName });
        }
      }

      this.watchers.clear();
      this.catalog.clear();

      logger.info("NodeLoader cleanup completed");
    } catch (error) {
      logger.error("Failed to cleanup NodeLoader", { error });
    }
  }
}
