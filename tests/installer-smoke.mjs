import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const folder = mkdtempSync(join(tmpdir(), "nodedrop-installer-"));
function generate() {
  const proc = spawn(process.execPath, ["installer/install.js", "--config-only"], {
    stdio: ["pipe", "pipe", "pipe"], timeout: 30000,
  });
  const answers = [folder, "5678", "workflow.example.com", ""];
  let out = "";
  proc.stdout.on("data", chunk => {
    out += chunk.toString();
    if (out.endsWith("]: ") || out.endsWith("): ")) {
      if (answers.length) proc.stdin.write(answers.shift() + "\n");
    }
  });
  proc.stderr.resume();
  return new Promise((resolve, reject) => {
    proc.once("error", reject);
    proc.once("close", code => resolve({ code, out }));
  });
}
try {
  const first = await generate();
  assert.equal(first.code, 0);
  assert.ok(first.out.includes("Configuration verified."));
  const read = file => readFileSync(join(folder, file), "utf8");
  const config = read("docker-compose.yml");
  assert.match(config, /pg_isready -h 127\.0\.0\.1 -U postgres -d node_drop/);
  assert.doesNotMatch(config, /docker\.sock|host-compose/);
  assert.match(config, /pgvector\/pgvector:pg15/);
  {
    const env = {
      ...process.env, PUBLIC_URL: "https://workflow.example.com", DISABLE_REGISTRATION: "true",
      SMTP_HOST: "smtp.example.com", SMTP_FROM: "test@example.com", SMTP_PORT: "465",
      SMTP_USER: "local", SMTP_PASSWORD: "local-only",
      POSTGRES_PASSWORD: "synthetic-only", JWT_SECRET: "a".repeat(64),
      BETTER_AUTH_SECRET: "b".repeat(64), CREDENTIAL_ENCRYPTION_KEY: "c".repeat(64),
    };
    for (const files of [["docker-compose.yml"], ["docker-compose.published.yml"],
      ["docker-compose.yml", "docker-compose.workers.yml"], [join(folder, "docker-compose.yml")]]) {
      const { services } = JSON.parse(execFileSync("docker", [
        "compose", "--env-file", join(folder, ".env"), ...files.flatMap(path => ["-f", path]),
        "config", "--format", "json",
      ], { env, encoding: "utf8", timeout: 15000 }));
      for (const service of [services.postgres, services.redis]) assert.ok(!service.ports?.length);
      assert.match(services.postgres.healthcheck.test.join(" "), /pg_isready -h 127\.0\.0\.1 -U postgres -d node_drop/);
      assert.equal(services.nodedrop.ports[0].target, 5678);
      assert.equal(services.nodedrop.user, "1001:1001");
      for (const key of ["SMTP_HOST", "SMTP_FROM", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD"]) {
        assert.ok(services.nodedrop.environment[key] === env[key], "Missing " + key);
      }
      if (files.includes("docker-compose.workers.yml")) {
        assert.equal(services["nodedrop-worker"].user, "1001:1001");
        assert.ok(!services["nodedrop-worker"].ports?.length);
        assert.equal(services.nodedrop.environment.WORKER_MODE, "api-only");
      }
      for (const service of Object.values(services)) {
        for (const volume of service.volumes ?? []) {
          assert.equal(volume.type, "volume");
          assert.doesNotMatch(volume.target, /docker\.sock/);
        }
      }
    }
    console.log("PASS Compose permissions, mounts and service ports");
  }
  const env = read(".env");
  const get = name => env.split(/\r?\n/).find(line => line.startsWith(name + "="))?.split("=")[1];
  const secrets = ["JWT_SECRET", "BETTER_AUTH_SECRET", "CREDENTIAL_ENCRYPTION_KEY", "POSTGRES_PASSWORD"].map(get);
  assert.ok(secrets.every(value => value && value.length >= 16 && !config.includes(value) && !first.out.includes(value)));
  assert.equal(new Set(secrets).size, secrets.length);
  assert.ok(/^[a-f0-9]{64}$/.test(get("CREDENTIAL_ENCRYPTION_KEY")));
  assert.equal(get("PUBLIC_URL"), "https://workflow.example.com");
  assert.equal((await generate()).code, 1);
  assert.ok(read(".env") === env);
  console.log("PASS installer configuration, unique secrets and overwrite protection");
} finally {
  for (const file of ["README.md", ".env", "docker-compose.yml"]) {
    try { unlinkSync(join(folder, file)); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  rmdirSync(folder);
}
