const path = require('path');
function requireFromNodeModules(moduleName) {
  try {
    // Try to require from this file's directory first
    return require(moduleName);
  } catch (error) {
    // If that fails, try from the node_modules in this package
    const modulePath = path.join(__dirname, '..', 'node_modules', moduleName);
    return require(modulePath);
  }
}
module.exports = requireFromNodeModules;
