/**
 * Test for empty property name scenario
 * Run with: node backend/custom-nodes/packages/http-response/test-empty-property.js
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

    console.log('\n📤 Output (shown in UI):');
    console.log(JSON.stringify(result[0].main[0].json, null, 2));

    const isEmpty = JSON.stringify(result[0].main[0].json) === '{}';
    console.log(`\n${isEmpty ? '❌ EMPTY' : '✅ HAS DATA'}`);

    return result;
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
    return null;
  }
}

const testData = {
  main: [[
    {
      json: {
        rows: [
          { id: 1, name: "Alice", email: "alice@example.com" },
          { id: 2, name: "Bob", email: "bob@example.com" }
        ],
        rowCount: 2
      }
    }
  ]]
};

(async () => {
  console.log('🧪 Testing Empty Property Name Scenarios\n');

  // Test 1: Empty property name, no filtering
  await runTest(
    'Empty property name, no filtering',
    testData,
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',  // Empty
      filterFields: false,  // Disabled
      fieldsToInclude: '',
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Test 2: Empty property name, filtering enabled but empty fields
  await runTest(
    'Empty property name, filtering enabled but empty fields',
    testData,
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',  // Empty
      filterFields: true,  // Enabled
      fieldsToInclude: '',  // Empty - should return all data
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Test 3: Empty property name, filtering with fields (old format - string)
  await runTest(
    'Empty property name, filtering with specific fields (old format)',
    testData,
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',  // Empty
      filterFields: true,  // Enabled
      fieldsToInclude: 'rows,rowCount',  // Old format: comma-separated string
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  // Test 4: New format - fixedCollection
  await runTest(
    'Filtering with new multi-select format',
    testData,
    {
      responseMode: 'inputData',
      statusCode: 200,
      bodyFormat: 'json',
      propertyName: '',
      filterFields: true,
      fieldsToInclude: {  // New format: fixedCollection
        fields: [
          { name: 'rows' },
          { name: 'rowCount' }
        ]
      },
      putResponseHeaders: false,
      enableCors: true,
      corsOrigin: '*',
      corsMethods: 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
      corsHeaders: 'Content-Type, Authorization',
      setCookies: '[]'
    }
  );

  console.log('\n' + '='.repeat(70));
  console.log('✅ All tests completed!');
  console.log('='.repeat(70));
})();
