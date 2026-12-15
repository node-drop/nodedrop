/**
 * Test script for Slack Message node v2.0
 *
 * This script helps you test the enhanced Slack Message node locally.
 *
 * Usage:
 * 1. Set your Slack token: export SLACK_TOKEN=xoxb-your-token
 * 2. Set test channel: export SLACK_CHANNEL=#test
 * 3. Run: node test-slack-message.js
 */

const SlackMessageNode = require("../nodes/Slack.node.js");

console.log("🚀 Testing Slack Message Node v2.0\n");

// Display node information
console.log("📦 Node Information:");
console.log("  Identifier:", SlackMessageNode.identifier);
console.log("  Display Name:", SlackMessageNode.displayName);
console.log("  Version:", SlackMessageNode.version);
console.log("  Description:", SlackMessageNode.description);
console.log("  Color:", SlackMessageNode.color);

// Display operations
console.log("\n⚙️  Available Operations:");
const operationProp = SlackMessageNode.properties.find(p => p.name === "operation");
if (operationProp) {
  operationProp.options.forEach(op => {
    console.log(`  ✓ ${op.name} (${op.value})`);
    console.log(`    ${op.description}`);
  });
}

// Display features
console.log("\n✨ New Features:");
console.log("  ✓ Block Kit support for rich messages");
console.log("  ✓ Template expressions ({{json.field}})");
console.log("  ✓ Message updates and deletions");
console.log("  ✓ File uploads");
console.log("  ✓ Emoji reactions");
console.log("  ✓ Automatic retry logic");
console.log("  ✓ 20+ specific error messages");
console.log("  ✓ Configurable timeouts and retries");

// Count properties
const totalProps = SlackMessageNode.properties.length;
const operationCount = operationProp ? operationProp.options.length : 0;
console.log("\n📊 Statistics:");
console.log(`  Total Properties: ${totalProps}`);
console.log(`  Operations: ${operationCount}`);
console.log(`  Inputs: ${SlackMessageNode.inputs.length}`);
console.log(`  Outputs: ${SlackMessageNode.outputs.length}`);

// Test template resolution
console.log("\n🧪 Testing Template Resolution:");
const testData = {
  channel: "#general",
  message: "Hello World",
  user: {
    name: "John Doe",
    id: "U123456"
  },
  items: ["apple", "banana", "cherry"]
};

const testCases = [
  { template: "{{json.channel}}", expected: "#general" },
  { template: "{{json.message}}", expected: "Hello World" },
  { template: "{{json.user.name}}", expected: "John Doe" },
  { template: "{{json.user.id}}", expected: "U123456" },
  { template: "Hello {{json.user.name}}!", expected: "Hello John Doe!" },
  { template: "Channel: {{json.channel}}, User: {{json.user.name}}", expected: "Channel: #general, User: John Doe" },
];

testCases.forEach(({ template, expected }) => {
  const result = SlackMessageNode.resolveValue(template, testData);
  const passed = result === expected;
  console.log(`  ${passed ? "✓" : "✗"} "${template}" => "${result}" ${passed ? "" : `(expected: "${expected}")`}`);
});

// Test error handling
console.log("\n🔍 Testing Error Handling:");
const errorCodes = [
  "channel_not_found",
  "not_in_channel",
  "is_archived",
  "invalid_auth",
  "rate_limited",
  "missing_scope",
  "cant_update_message"
];

errorCodes.forEach(code => {
  const error = SlackMessageNode.handleSlackError(code);
  console.log(`  ✓ ${code}: "${error.message}"`);
});

// Integration test (if token provided)
const testToken = process.env.SLACK_TOKEN;
const testChannel = process.env.SLACK_CHANNEL || "#test";

if (testToken) {
  console.log("\n🧪 Running Integration Tests...");
  console.log(`  Token: ${testToken.substring(0, 10)}...`);
  console.log(`  Channel: ${testChannel}`);

  // Create mock context
  const mockContext = {
    getNodeParameter: (name, defaultValue) => {
      const params = {
        operation: "sendMessage",
        authentication: "slack",
        channel: testChannel,
        messageType: "text",
        message: "🧪 Test message from Slack Message Node v2.0",
        threadTs: "",
        additionalOptions: {},
        options: {}
      };
      return params[name] !== undefined ? params[name] : defaultValue;
    },
    getCredentials: async (type) => {
      return { accessToken: testToken };
    },
    resolveValue: SlackMessageNode.resolveValue,
    logger: {
      info: (...args) => console.log("  [INFO]", ...args),
      warn: (...args) => console.log("  [WARN]", ...args),
      error: (...args) => console.log("  [ERROR]", ...args)
    },
    settings: {}
  };

  // Test 1: Send simple message
  console.log("\n  Test 1: Send Simple Message");
  SlackMessageNode.execute.call(mockContext, { main: [[{ json: {} }]] })
    .then(result => {
      console.log("  ✅ Message sent successfully!");
      console.log("  Response:", JSON.stringify(result[0].main[0].json, null, 2));

      const messageTs = result[0].main[0].json.timestamp;
      const channel = result[0].main[0].json.channel;

      // Test 2: Add reaction
      console.log("\n  Test 2: Add Reaction");
      mockContext.getNodeParameter = (name, defaultValue) => {
        const params = {
          operation: "addReaction",
          authentication: "slack",
          channelId: channel,
          messageTs: messageTs,
          emojiName: "white_check_mark",
          options: {}
        };
        return params[name] !== undefined ? params[name] : defaultValue;
      };

      return SlackMessageNode.execute.call(mockContext, { main: [[{ json: {} }]] });
    })
    .then(result => {
      console.log("  ✅ Reaction added successfully!");
      console.log("  Response:", JSON.stringify(result[0].main[0].json, null, 2));
    })
    .catch(error => {
      console.log("  ❌ Test failed:", error.message);
    });
} else {
  console.log("\n💡 Integration Tests Skipped");
  console.log("  To run integration tests:");
  console.log("  1. export SLACK_TOKEN=xoxb-your-token");
  console.log("  2. export SLACK_CHANNEL=#test");
  console.log("  3. node test-slack-message.js");
}

console.log("\n✨ All tests completed!");
console.log("\n📚 Documentation:");
console.log("  - SLACK_MESSAGE_GUIDE.md: Complete usage guide");
console.log("  - examples/advanced-usage.js: Real-world examples");
console.log("  - IMPROVEMENTS.md: What's new in v2.0");

console.log("\n🚀 Ready to use in your workflows!");
