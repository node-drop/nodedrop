/**
 * Test for your specific use case
 * Run with: node backend/custom-nodes/packages/http-response/test-your-case.js
 */

const HttpResponseNode = require('./nodes/HttpResponse.node.js');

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
  console.log(`\n${'='.repeat(70)}`);
  console.log(`TEST: ${testName}`);
  console.log('='.repeat(70));

  try {
    const context = createMockContext(parameters);
    const execute = HttpResponseNode.execute.bind(context);
    const result = await execute(inputData);

    console.log('\n📤 Response Body (shown in UI):');
    console.log(JSON.stringify(result[0].main[0].json, null, 2));

    console.log('\n📤 Full HTTP Response Data (for webhook handler):');
    console.log(JSON.stringify(result[0].main[0]._httpResponseData, null, 2));

    // Check if passwords are removed from the body
    const body = result[0].main[0]._httpResponseData.body;
    const hasPassword = JSON.stringify(body).includes('password');

    console.log(`\n${hasPassword ? '❌' : '✅'} Password ${hasPassword ? 'FOUND' : 'REMOVED'}`);

    return result;
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
    return null;
  }
}

// Your actual data structure
const yourData = {
  main: [[
    {
      json: {
        rows: [
          {
            id: "cmhn9fmii0008az5xaiqxvaq0",
            email: "sohaail.ahm@gmail.com",
            password: "$2a$12$cXjJUmvxqpYgTDb0bCPW9uFHHTLUeBHMVZBA6u/kEHjZik5j1FSte",
            name: "Nauman Ahmad",
            role: "USER",
            active: true,
            createdAt: {},
            updatedAt: {},
            preferences: { theme: "light", canvas: {} },
            resetToken: null,
            resetTokenExpiry: null
          },
          {
            id: "cmhv03aij00001za0xkcigf7k",
            email: "admin@node-drop.com",
            password: "$2a$10$pBwVb9bO/BnS9nXSBRZZzOzAUbK/PBgqTEkMgWomL7q9MUe0gVQQa",
            name: "Admin User",
            role: "ADMIN",
            active: true,
            createdAt: {},
            updatedAt: {},
            preferences: {},
            resetToken: null,
            resetTokenExpiry: null
          }
        ],
        rowCount: 3
      }
    }
  ]]
};

(async () => {
  console.log('🧪 Testing Your Specific Use Case\n');

  // Option 1: Extract rows and filter (returns just the array)
  console.log('\n📋 OPTION 1: Extract rows + Filter (Clean Array)');
  await runTest(
    'Extract "rows" property and filter fields',
    yourData,
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: 'rows',  // Extract just the rows array
      filterFields: true,
      fieldsToInclude: 'id,email,name,role,active,createdAt,updatedAt',
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Option 2: Keep structure but filter rows (more complex - needs custom handling)
  console.log('\n📋 OPTION 2: No property extraction, filter all');
  await runTest(
    'Filter entire object (keeps rowCount but passwords still in rows)',
    yourData,
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',  // Don't extract
      filterFields: true,
      fieldsToInclude: 'rows,rowCount',  // This won't filter inside rows!
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  console.log('\n' + '='.repeat(70));
  console.log('💡 RECOMMENDATION:');
  console.log('='.repeat(70));
  console.log('Use OPTION 1 configuration:');
  console.log('  - Property to Return: rows');
  console.log('  - Filter Fields: ✅ true');
  console.log('  - Fields to Include: id,email,name,role,active,createdAt,updatedAt');
  console.log('\nThis returns a clean array without passwords.');
  console.log('If you need rowCount, add it in a wrapper node or custom response.');
  console.log('='.repeat(70));
})();
