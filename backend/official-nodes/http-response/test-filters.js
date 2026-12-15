/**
 * Test script for HTTP Response node filtering functions
 * Run with: node backend/custom-nodes/packages/http-response/test-filters.js
 */

// Extract the helper functions to test them independently
function extractProperty(obj, path) {
  if (!path || !obj) return obj;

  try {
    const keys = path.split('.');
    let result = obj;

    for (const key of keys) {
      // Handle array notation: items[0]
      const arrayMatch = key.match(/^(\w+)\[(\d+)\]$/);
      if (arrayMatch) {
        const [, arrayKey, index] = arrayMatch;
        result = result[arrayKey]?.[parseInt(index)];
      } else {
        result = result[key];
      }

      if (result === undefined) return obj; // Return original if path not found
    }

    return result;
  } catch (error) {
    console.warn("Error extracting property, returning original object", {
      error: error.message,
      path
    });
    return obj;
  }
}

function filterObjectFields(data, fields) {
  if (!data || !fields || fields.length === 0) return data;

  // If data is an array, filter each item
  if (Array.isArray(data)) {
    return data.map(item => filterObjectFields(item, fields));
  }

  // If data is not an object, return as is
  if (typeof data !== 'object' || data === null) {
    return data;
  }

  const filtered = {};

  for (const field of fields) {
    // Handle nested fields (e.g., "user.name")
    if (field.includes('.')) {
      const parts = field.split('.');
      const firstKey = parts[0];

      if (data[firstKey] !== undefined) {
        if (!filtered[firstKey]) {
          filtered[firstKey] = {};
        }

        // Recursively get nested value
        let value = data[firstKey];
        for (let i = 1; i < parts.length; i++) {
          value = value?.[parts[i]];
        }

        // Set nested value
        let target = filtered[firstKey];
        for (let i = 1; i < parts.length - 1; i++) {
          if (!target[parts[i]]) {
            target[parts[i]] = {};
          }
          target = target[parts[i]];
        }
        target[parts[parts.length - 1]] = value;
      }
    } else {
      // Simple field
      if (data[field] !== undefined) {
        filtered[field] = data[field];
      }
    }
  }

  return filtered;
}

// Test cases
console.log('=== HTTP Response Node Filter Tests ===\n');

// Test 1: Simple field filtering
console.log('Test 1: Simple field filtering');
const test1Data = {
  id: 123,
  name: "John Doe",
  email: "john@example.com",
  password: "secret123",
  internal_notes: "VIP customer"
};
const test1Result = filterObjectFields(test1Data, ['id', 'name', 'email']);
console.log('Input:', JSON.stringify(test1Data, null, 2));
console.log('Fields:', ['id', 'name', 'email']);
console.log('Output:', JSON.stringify(test1Result, null, 2));
console.log('✅ Pass:', test1Result.id === 123 && test1Result.name === "John Doe" && !test1Result.password);
console.log('');

// Test 2: Array filtering
console.log('Test 2: Array filtering');
const test2Data = [
  { id: 1, name: "Alice", password: "hash1", role: "admin" },
  { id: 2, name: "Bob", password: "hash2", role: "user" }
];
const test2Result = filterObjectFields(test2Data, ['id', 'name']);
console.log('Input:', JSON.stringify(test2Data, null, 2));
console.log('Fields:', ['id', 'name']);
console.log('Output:', JSON.stringify(test2Result, null, 2));
console.log('✅ Pass:', test2Result.length === 2 && !test2Result[0].password && test2Result[0].name === "Alice");
console.log('');

// Test 3: Property extraction - simple
console.log('Test 3: Property extraction - simple path');
const test3Data = {
  success: true,
  data: {
    users: [
      { id: 1, name: "Alice" },
      { id: 2, name: "Bob" }
    ]
  }
};
const test3Result = extractProperty(test3Data, 'data.users');
console.log('Input:', JSON.stringify(test3Data, null, 2));
console.log('Path:', 'data.users');
console.log('Output:', JSON.stringify(test3Result, null, 2));
console.log('✅ Pass:', Array.isArray(test3Result) && test3Result.length === 2);
console.log('');

// Test 4: Property extraction - array index
console.log('Test 4: Property extraction - array index');
const test4Data = {
  items: [
    { id: 1, name: "First" },
    { id: 2, name: "Second" },
    { id: 3, name: "Third" }
  ]
};
const test4Result = extractProperty(test4Data, 'items[0]');
console.log('Input:', JSON.stringify(test4Data, null, 2));
console.log('Path:', 'items[0]');
console.log('Output:', JSON.stringify(test4Result, null, 2));
console.log('✅ Pass:', test4Result.id === 1 && test4Result.name === "First");
console.log('');

// Test 5: Combined - extract then filter
console.log('Test 5: Combined - extract property then filter fields');
const test5Data = {
  metadata: { page: 1 },
  data: {
    users: [
      { id: 1, name: "Alice", email: "alice@example.com", password: "hash1" },
      { id: 2, name: "Bob", email: "bob@example.com", password: "hash2" }
    ]
  }
};
const test5Extracted = extractProperty(test5Data, 'data.users');
const test5Result = filterObjectFields(test5Extracted, ['id', 'name', 'email']);
console.log('Input:', JSON.stringify(test5Data, null, 2));
console.log('Step 1 - Extract "data.users":', JSON.stringify(test5Extracted, null, 2));
console.log('Step 2 - Filter fields:', ['id', 'name', 'email']);
console.log('Output:', JSON.stringify(test5Result, null, 2));
console.log('✅ Pass:', test5Result.length === 2 && !test5Result[0].password && test5Result[0].email === "alice@example.com");
console.log('');

// Test 6: Nested field filtering
console.log('Test 6: Nested field filtering');
const test6Data = {
  id: 1,
  user: {
    name: "John",
    email: "john@example.com",
    password: "secret"
  },
  createdAt: "2024-01-01"
};
const test6Result = filterObjectFields(test6Data, ['id', 'user.name', 'user.email', 'createdAt']);
console.log('Input:', JSON.stringify(test6Data, null, 2));
console.log('Fields:', ['id', 'user.name', 'user.email', 'createdAt']);
console.log('Output:', JSON.stringify(test6Result, null, 2));
console.log('✅ Pass:', test6Result.id === 1 && test6Result.user.name === "John" && !test6Result.user.password);
console.log('');

// Test 7: Empty/null handling
console.log('Test 7: Empty/null handling');
const test7aResult = filterObjectFields(null, ['id', 'name']);
const test7bResult = filterObjectFields({}, ['id', 'name']);
const test7cResult = filterObjectFields({ id: 1 }, []);
console.log('filterObjectFields(null, ["id", "name"]):', test7aResult);
console.log('filterObjectFields({}, ["id", "name"]):', JSON.stringify(test7bResult));
console.log('filterObjectFields({id: 1}, []):', JSON.stringify(test7cResult));
console.log('✅ Pass:', test7aResult === null && JSON.stringify(test7bResult) === '{}' && test7cResult.id === 1);
console.log('');

// Test 8: Non-existent fields
console.log('Test 8: Non-existent fields');
const test8Data = { id: 1, name: "Test" };
const test8Result = filterObjectFields(test8Data, ['id', 'nonexistent', 'name']);
console.log('Input:', JSON.stringify(test8Data));
console.log('Fields:', ['id', 'nonexistent', 'name']);
console.log('Output:', JSON.stringify(test8Result));
console.log('✅ Pass:', test8Result.id === 1 && test8Result.name === "Test" && !test8Result.nonexistent);
console.log('');

console.log('=== All Tests Complete ===');
