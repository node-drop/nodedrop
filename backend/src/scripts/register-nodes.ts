#!/usr/bin/env node
/**
 * Script to automatically register all discovered nodes
 * Run this to register all nodes in the nodes directory without manual configuration
 */

import { NodeService } from "../services";
import { nodeDiscovery } from "../utils/NodeDiscovery";
import { logger } from "../utils/logger";

async function registerAllDiscoveredNodes() {

  const nodeService = new NodeService();

  try {
    logger.info("🔄 Auto-discovering and registering nodes...\n");

    // Load built-in nodes (core) and custom nodes separately
    const builtInNodeInfos = await nodeDiscovery.loadAllNodes();
    const customNodeInfos = await nodeDiscovery.loadCustomNodes();
    
    const builtInNodes = builtInNodeInfos.map(info => info.definition);
    const customNodes = customNodeInfos.map(info => info.definition);

    logger.info(`📦 Discovered nodes:`);
    logger.info(`   Built-in (core): ${builtInNodes.length}`);
    logger.info(`   Custom: ${customNodes.length}`);
    logger.info(`   Total: ${builtInNodes.length + customNodes.length}\n`);

    let registered = 0;
    let failed = 0;

    // Register built-in nodes as CORE
    logger.info("🔧 Registering built-in nodes (core)...\n");
    for (const node of builtInNodes) {
      try {
        const result = await nodeService.registerNode(node, true); // isCore = true

        if (result.success) {
          logger.info(`✅ Core: ${node.displayName} (${node.name})`);
          registered++;
        } else {
          logger.error(`❌ Failed: ${node.displayName} (${node.name})`);
          result.errors?.forEach((error) => logger.error(`   ${error}`));
          failed++;
        }
      } catch (error) {
        logger.error(`❌ Error registering ${node.displayName}`, { error });
        failed++;
      }
    }

    // Register custom nodes as NON-CORE
    logger.info("\n📦 Registering custom nodes (non-core)...\n");
    for (const node of customNodes) {
      try {
        const result = await nodeService.registerNode(node, false); // isCore = false

        if (result.success) {
          logger.info(`✅ Custom: ${node.displayName} (${node.name})`);
          registered++;
        } else {
          logger.error(`❌ Failed: ${node.displayName} (${node.name})`);
          result.errors?.forEach((error) => logger.error(`   ${error}`));
          failed++;
        }
      } catch (error) {
        logger.error(`❌ Error registering ${node.displayName}`, { error });
        failed++;
      }
    }

    logger.info(`\n📊 Summary:`);
    logger.info(`   Core nodes: ${builtInNodes.length}`);
    logger.info(`   Custom nodes: ${customNodes.length}`);
    logger.info(`   Registered: ${registered}`);
    logger.info(`   Failed: ${failed}`);
    logger.info(`   Total: ${builtInNodes.length + customNodes.length}`);

    // Show nodes grouped by directory
    logger.info(`\n📁 Nodes by directory:`);
    const nodesByDir = await nodeDiscovery.getNodesByDirectory();
    for (const [dirName, nodes] of Object.entries(nodesByDir)) {
      logger.info(`   ${dirName}/`);
      nodes.forEach((node) => {
        logger.info(`     └─ ${node.displayName}`);
      });
    }
  } catch (error) {
    logger.error("❌ Fatal error", { error });
    process.exit(1);
  }
}

// Run the registration
registerAllDiscoveredNodes()
  .then(async () => {
    logger.info("\n✅ Auto-registration complete");
    
    // Try to reload nodes in the running server
    try {
      logger.info("\n🔄 Reloading nodes in running server...");
      const serverUrl = process.env.BACKEND_URL || 'http://localhost:5678';
      const response = await fetch(`${serverUrl}/api/node-types/reload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      
      if (response.ok) {
        const result = await response.json();
        logger.info(`✅ Server registry reloaded: ${result.message}`);
      } else {
        logger.warn(`⚠️  Could not reload server registry (server may not be running): ${response.status} ${response.statusText}`);
      }
    } catch (reloadError) {
      logger.warn("⚠️  Could not reload server registry (server may not be running)");
    }
    
    process.exit(0);
  })
  .catch((error) => {
    logger.error("\n❌ Auto-registration failed", { error });
    process.exit(1);
  });
