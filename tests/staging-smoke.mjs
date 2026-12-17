import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const image = process.argv[2];
assert.ok(image, "Pass a prebuilt local candidate image");
const random = () => randomBytes(32).toString("hex");
const env = {
  ...process.env,
  STAGING_IMAGE: image,
  SERVICE_PASSWORD_64_DATABASE: random(),
  SERVICE_PASSWORD_64_AUTH: random(),
  SERVICE_PASSWORD_64_JWT: random(),
  SERVICE_HEX_64_CIPHER: random(),
};
const args = ["compose", "-p", "ndstage" + random().slice(0, 12), "-f", "docker-compose.staging.yml"];
const compose = (...cmd) => execFileSync("docker", [...args, ...cmd], {
  env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
});

const missing = spawnSync("docker", [...args, "config", "--quiet"], {
  env: { ...env, STAGING_IMAGE: "" }, encoding: "utf8",
});
assert.notEqual(missing.status, 0);
assert.match(missing.stderr, /STAGING_IMAGE/);
const config = JSON.parse(compose("config", "--format", "json"));
assert.equal(config.networks.rehearsal.internal, true);
for (const service of Object.values(config.services)) {
  assert.ok(!service.build, "Do not compile on the staging host");
  assert.ok(!service.ports?.length);
  assert.deepEqual(Object.keys(service.networks), ["rehearsal"]);
  assert.equal(service.labels["traefik.enable"], "false");
}
for (const name of ["stage-api", "stage-worker"]) {
  assert.equal(config.services[name].image, image);
  assert.equal(config.services[name].pull_policy, "never");
}

try {
  compose("up", "--no-build", "--wait", "--wait-timeout", "150");
  const health = JSON.parse(compose("exec", "-T", "stage-api", "curl", "-fsS", "http://127.0.0.1:5678/health"));
  assert.equal(health.status, "ok");
  assert.equal(health.worker, null);
  assert.ok(health.nodes.registered_count > 0);
  console.log("PASS private staging API, separate worker and prebuilt image requirement");
} finally {
  compose("down", "--volumes", "--timeout", "10");
}
