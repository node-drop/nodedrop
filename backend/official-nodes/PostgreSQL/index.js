const { nodeDrop } = require("./package.json");
const load = path => require("./" + path);
module.exports = {
  nodes: nodeDrop.nodes.map(load),
  credentials: nodeDrop.credentials.map(load),
  oauthProviders: nodeDrop.oauthProviders.map(load),
};
