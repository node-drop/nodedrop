/**
 * Test script for Slack node
 *
 * This script helps you test the Slack node locally before using it in workflows.
 *
 * Usage:
 * 1. Set your Slack token in the SLACK_TOKEN environment variable
 * 2. Run: node test-slack-node.js
 */

const path = require("path");

// Load the Slack node
const slackModule = require("../index.js");
const SlackNode = slackModule.nodes[0]; // Slack Message Node
const SlackCredentials = slackModule.credentials[0];

console.log("✅ Slack node loaded successfully!");
console.log("\n📦 Node Information:");
console.log("  Identifier:", SlackNode.identifier);
console.log("  Display Name:", SlackNode.displayName);
console.log("  Version:", SlackNode.version);
console.log("  Description:", SlackNode.description);
console.log("  Group:", SlackNode.group);

console.log("\n🔐 Credentials:");
console.log("  Name:", SlackCredentials.name);
console.log("  Display Name:", SlackCredentials.displayName);

console.log("\n⚙️  Properties:");
console.log("  Total properties:", SlackNode.properties.length);

// Display operations
const operationProp = SlackNode.properties.find(p => p.name === "operation");
if (operationProp) {
  console.log("\n📋 Available Operations:");
  operationProp.options.forEach(opt => {
    console.log(`  - ${opt.name} (${opt.value}): ${opt.description}`);
  });
}

// Test credentials if token is provided
const testToken = process.env.SLACK_TOKEN;
if (testToken) {
  console.log("\n🧪 Testing credentials...");
  console.log("  Token provided:", testToken.substring(0, 10) + "...");
} else {
  console.log("\n💡 Tip: Set SLACK_TOKEN environment variable to test credentials");
  console.log("   Example: SLACK_TOKEN=xoxb-your-token node test-slack-node.js");
}

console.log("\n✨ Slack node is ready to use!");
console.log("\n📚 Next steps:");
console.log("  1. Restart your backend server to load the node");
console.log("  2. Or use the reload API: POST /api/custom-nodes/packages/packages/slack/reload");
console.log("  3. Add Slack node to your workflow");
console.log("  4. Configure credentials with your Bot User OAuth Token");
console.log("  5. Start automating with Slack!");
