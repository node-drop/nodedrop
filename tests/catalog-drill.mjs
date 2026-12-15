// Runs in a separate process against only the smoke project's synthetic workspaces.
import assert from "node:assert/strict";
import { NodeService } from "./src/services/nodes/NodeService";
import { NodeLoader } from "./src/services/nodes/NodeLoader";
import { installPackage, uninstallPackage } from "./src/services/nodes/PackageInstallations";

const host = new NodeService();
await host.loadBuiltInNodes();
const loader = new NodeLoader(host, { registerCredentialType() {} });
await loader.initialize();
const catalog = loader.getCatalog();
const pkg = catalog.find(p => p.id === "delay");
assert.ok(pkg);
const name = pkg.definitions[0].name;
const visible = async ws => (await host.getNodeTypes({ workspaceId: ws })).some(node => node.name === name);
async function check(ws, expected) {
  assert.equal(await host.canAccessNode(name, ws), expected);
  assert.equal(await visible(ws), expected);
}
if (fixture.phase === "install") {
  await check(fixture.a, false);
  await check(fixture.b, false);
  await assert.rejects(installPackage(fixture.a, catalog, pkg.id, "999.0.0"));
  await check(fixture.a, false);
  await installPackage(fixture.a, catalog, pkg.id);
  await installPackage(fixture.a, catalog, pkg.id);
  await check(fixture.a, true);
  await check(fixture.b, false);
  await assert.rejects(uninstallPackage(fixture.b, name));
  await check(fixture.a, true);
} else {
  assert.equal(fixture.phase, "remove");
  await check(fixture.a, true);
  await check(fixture.b, false);
  await installPackage(fixture.b, catalog, pkg.id);
  await uninstallPackage(fixture.a, name);
  await check(fixture.a, false);
  await check(fixture.b, true);
  await uninstallPackage(fixture.b, name);
  await check(fixture.b, false);
}
await loader.cleanup();
console.log("PASS catalog " + fixture.phase);
process.exit(0);
