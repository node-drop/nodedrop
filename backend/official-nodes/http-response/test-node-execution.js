/**
 * Integration test for HTTP Response node
 * Simulates actual node execution
 * Run with: node backend/custom-nodes/packages/http-response/test-node-execution.js
 */

const HttpResponseNode = require('./nodes/HttpResponse.node.js');

// Mock context for the node
function createMockContext(parameters) {
  return {
    getNodeParameter: async function(name) {
      return parameters[name];
    },
    logger: {
      info: (...args) => console.log('[INFO]', ...args),
      warn: (...args) => console.warn('[WARN]', ...args),
      error: (...args) => console.error('[ERROR]', ...args),
    }
  };
}

async function runTest(testName, inputData, parameters) {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`TEST: ${testName}`);
  console.log('='.repeat(60));

  console.log('\n📥 Input Data:');
  console.log(JSON.stringify(inputData, null, 2));

  console.log('\n⚙️  Parameters:');
  console.log(JSON.stringify(parameters, null, 2));

  try {
    // Create mock context
    const context = createMockContext(parameters);

    // Bind the execute function to the mock context
    const execute = HttpResponseNode.execute.bind(context);

    // Execute the node
    const result = await execute(inputData);

    console.log('\n📤 Output:');
    console.log(JSON.stringify(result, null, 2));

    console.log('\n✅ Test completed successfully');
    return result;
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
    console.error(error.stack);
    return null;
  }
}

// Run tests
(async () => {
  console.log('🧪 HTTP Response Node Integration Tests\n');

  // Test 1: Simple field filtering
  await runTest(
    'Simple Field Filtering',
    {
      main: [[
        {
          json: {
            id: 123,
            name: "John Doe",
            email: "john@example.com",
            password: "secret123",
            internal_notes: "VIP customer"
          }
        }
      ]]
    },
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',
      filterFields: true,
      fieldsToInclude: 'id,name,email',
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Test 2: Extract property then filter
  await runTest(
    'Extract Property + Filter Fields',
    {
      main: [[
        {
          json: {
            metadata: { page: 1 },
            data: {
              users: [
                { id: 1, name: "Alice", email: "alice@example.com", password: "hash1" },
                { id: 2, name: "Bob", email: "bob@example.com", password: "hash2" }
              ]
            }
          }
        }
      ]]
    },
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: 'data.users',
      filterFields: true,
      fieldsToInclude: 'id,name,email',
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Test 3: Multiple items (array input)
  await runTest(
    'Multiple Items with Filtering',
    {
      main: [[
        {
          json: { id: 1, name: "Alice", password: "hash1", role: "admin" }
        },
        {
          json: { id: 2, name: "Bob", password: "hash2", role: "user" }
        }
      ]]
    },
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',
      filterFields: true,
      fieldsToInclude: 'id,name',
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Test 4: No filtering (return all)
  await runTest(
    'No Filtering - Return All Data',
    {
      main: [[
        {
          json: {
            id: 123,
            name: "John Doe",
            email: "john@example.com",
            password: "secret123"
          }
        }
      ]]
    },
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',
      filterFields: false,
      fieldsToInclude: '',
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Test 5: Custom response body (not using input data)
  await runTest(
    'Custom Response Body',
    {
      main: [[
        {
          json: { someData: "ignored" }
        }
      ]]
    },
    {
      responseMode: 'responseData',
      statusCode: 200,
      responseBody: '{"success": true, "message": "Custom response"}',
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  console.log('\n' + '='.repeat(60));
  console.log('🎉 All integration tests completed!');
  console.log('='.repeat(60));
})();
