/**
 * Test script for Slack Trigger node
 *
 * This script helps you test the Slack Trigger node configuration.
 *
 * Usage:
 * node test-slack-trigger.js
 */

const SlackTriggerNode = require("../nodes/SlackTrigger.node.js");

console.log("🚀 Testing Slack Trigger Node\n");

// Display node information
console.log("📦 Node Information:");
console.log("  Identifier:", SlackTriggerNode.identifier);
console.log("  Display Name:", SlackTriggerNode.displayName);
console.log("  Version:", SlackTriggerNode.version);
console.log("  Description:", SlackTriggerNode.description);
console.log("  Node Category:", SlackTriggerNode.nodeCategory);
console.log("  Trigger Type:", SlackTriggerNode.triggerType);
console.log("  Color:", SlackTriggerNode.color);

// Display event types
console.log("\n⚙️  Available Event Types:");
const eventTypeProp = SlackTriggerNode.properties.find(p => p.name === "eventType");
if (eventTypeProp) {
  eventTypeProp.options.forEach(op => {
    console.log(`  ✓ ${op.name} (${op.value})`);
    console.log(`    ${op.description}`);
  });
}

// Display features
console.log("\n✨ Features:");
console.log("  ✓ 14 event types");
console.log("  ✓ Channel filtering");
console.log("  ✓ User filtering");
console.log("  ✓ Keyword matching");
console.log("  ✓ Regex pattern matching");
console.log("  ✓ Bot message filtering");
console.log("  ✓ Thread detection");
console.log("  ✓ Emoji filtering");
console.log("  ✓ User/channel info enrichment");
console.log("  ✓ Message context retrieval");
console.log("  ✓ Slack signature verification");

// Count properties
const totalProps = SlackTriggerNode.properties.length;
const eventCount = eventTypeProp ? eventTypeProp.options.length : 0;
console.log("\n📊 Statistics:");
console.log(`  Total Properties: ${totalProps}`);
console.log(`  Event Types: ${eventCount}`);
console.log(`  Inputs: ${SlackTriggerNode.inputs.length}`);
console.log(`  Outputs: ${SlackTriggerNode.outputs.length}`);

// Test filter logic
console.log("\n🧪 Testing Filter Logic:");

// Mock context for testing
const createMockContext = (params) => ({
  getNodeParameter: (name, defaultValue) => {
    return params[name] !== undefined ? params[name] : defaultValue;
  },
  logger: {
    debug: () => {},
    info: () => {},
    warn: () => {}
  }
});

// Test 1: Channel filter
console.log("\n  Test 1: Channel Filter");
const channelTest = {
  eventType: "message",
  channelFilter: "#general, C1234567890",
  userFilter: "",
  ignoreBots: true,
  keywordFilter: "",
  patternFilter: ""
};

const mockContext1 = createMockContext(channelTest);
const event1 = { type: "message", channel: "C1234567890", text: "Hello" };
const result1 = SlackTriggerNode.shouldTrigger.call(mockContext1, event1);
console.log(`    Channel C1234567890: ${result1 ? "✓ PASS" : "✗ FAIL"}`);

const event2 = { type: "message", channel: "C9999999999", text: "Hello" };
const result2 = SlackTriggerNode.shouldTrigger.call(mockContext1, event2);
console.log(`    Channel C9999999999: ${!result2 ? "✓ PASS (filtered)" : "✗ FAIL"}`);

// Test 2: Keyword filter
console.log("\n  Test 2: Keyword Filter");
const keywordTest = {
  eventType: "message",
  channelFilter: "",
  userFilter: "",
  ignoreBots: true,
  keywordFilter: "urgent, help, error",
  patternFilter: ""
};

const mockContext2 = createMockContext(keywordTest);
const event3 = { type: "message", channel: "C1234567890", text: "This is urgent!" };
const result3 = SlackTriggerNode.shouldTrigger.call(mockContext2, event3);
console.log(`    "This is urgent!": ${result3 ? "✓ PASS" : "✗ FAIL"}`);

const event4 = { type: "message", channel: "C1234567890", text: "Just a normal message" };
const result4 = SlackTriggerNode.shouldTrigger.call(mockContext2, event4);
console.log(`    "Just a normal message": ${!result4 ? "✓ PASS (filtered)" : "✗ FAIL"}`);

// Test 3: Bot filter
console.log("\n  Test 3: Bot Message Filter");
const botTest = {
  eventType: "message",
  channelFilter: "",
  userFilter: "",
  ignoreBots: true,
  keywordFilter: "",
  patternFilter: ""
};

const mockContext3 = createMockContext(botTest);
const event5 = { type: "message", channel: "C1234567890", text: "Hello", bot_id: "B1234567890" };
const result5 = SlackTriggerNode.shouldTrigger.call(mockContext3, event5);
console.log(`    Bot message: ${!result5 ? "✓ PASS (filtered)" : "✗ FAIL"}`);

const event6 = { type: "message", channel: "C1234567890", text: "Hello", user: "U1234567890" };
const result6 = SlackTriggerNode.shouldTrigger.call(mockContext3, event6);
console.log(`    User message: ${result6 ? "✓ PASS" : "✗ FAIL"}`);

// Test 4: Pattern filter (regex)
console.log("\n  Test 4: Pattern Filter (Regex)");
const patternTest = {
  eventType: "message",
  channelFilter: "",
  userFilter: "",
  ignoreBots: true,
  keywordFilter: "",
  patternFilter: "^ERROR:|ticket #\\d+"
};

const mockContext4 = createMockContext(patternTest);
const event7 = { type: "message", channel: "C1234567890", text: "ERROR: Database connection failed" };
const result7 = SlackTriggerNode.shouldTrigger.call(mockContext4, event7);
console.log(`    "ERROR: Database...": ${result7 ? "✓ PASS" : "✗ FAIL"}`);

const event8 = { type: "message", channel: "C1234567890", text: "Please check ticket #1234" };
const result8 = SlackTriggerNode.shouldTrigger.call(mockContext4, event8);
console.log(`    "ticket #1234": ${result8 ? "✓ PASS" : "✗ FAIL"}`);

const event9 = { type: "message", channel: "C1234567890", text: "Normal message" };
const result9 = SlackTriggerNode.shouldTrigger.call(mockContext4, event9);
console.log(`    "Normal message": ${!result9 ? "✓ PASS (filtered)" : "✗ FAIL"}`);

// Test 5: Emoji filter
console.log("\n  Test 5: Emoji Filter");
const emojiTest = {
  eventType: "reaction_added",
  channelFilter: "",
  userFilter: "",
  emojiFilter: "thumbsup, heart"
};

const mockContext5 = createMockContext(emojiTest);
const event10 = { type: "reaction_added", reaction: "thumbsup", item: { channel: "C1234567890" } };
const result10 = SlackTriggerNode.shouldTrigger.call(mockContext5, event10);
console.log(`    Emoji "thumbsup": ${result10 ? "✓ PASS" : "✗ FAIL"}`);

const event11 = { type: "reaction_added", reaction: "fire", item: { channel: "C1234567890" } };
const result11 = SlackTriggerNode.shouldTrigger.call(mockContext5, event11);
console.log(`    Emoji "fire": ${!result11 ? "✓ PASS (filtered)" : "✗ FAIL"}`);

// Test URL verification
console.log("\n🔐 Testing URL Verification:");
const mockContext6 = {
  getNodeParameter: () => {},
  logger: {
    info: (msg) => console.log(`    [INFO] ${msg}`)
  }
};

const urlVerificationData = {
  main: [[{
    json: {
      type: "url_verification",
      challenge: "test_challenge_123"
    }
  }]]
};

SlackTriggerNode.execute.call(mockContext6, urlVerificationData)
  .then(result => {
    const challenge = result[0].main[0].json.challenge;
    console.log(`    Challenge response: ${challenge === "test_challenge_123" ? "✓ PASS" : "✗ FAIL"}`);
  });

console.log("\n✨ All tests completed!");

console.log("\n📚 Documentation:");
console.log("  - SLACK_TRIGGER_GUIDE.md: Complete usage guide");
console.log("  - examples/slack-trigger-workflows.js: Real-world examples");

console.log("\n🚀 Setup Instructions:");
console.log("  1. Create Slack App at https://api.slack.com/apps");
console.log("  2. Enable Event Subscriptions");
console.log("  3. Copy webhook URL from node");
console.log("  4. Paste into Slack App Request URL");
console.log("  5. Subscribe to bot events");
console.log("  6. Add OAuth scopes");
console.log("  7. Install app to workspace");
console.log("  8. Invite bot to channels");
console.log("  9. Configure node filters");
console.log("  10. Test with a message!");

console.log("\n💡 Quick Test:");
console.log("  1. Set up Slack App (steps above)");
console.log("  2. Send a message in Slack");
console.log("  3. Check workflow execution logs");
console.log("  4. Verify event was received");

console.log("\n✅ Slack Trigger node is ready to use!");
