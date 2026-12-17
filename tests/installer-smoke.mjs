import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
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
  assert.match(config, /REDIS_HOST=redis/);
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
  // Optional live exercise of the published and generated configurations.
  // Never run either against a persistent installation or an unpinned tag.
  const image = process.argv[2];
  if (image) {
    assert.match(image, /^(?:ghcr\.io\/node-drop\/nodedrop@sha256:[a-f0-9]{64}|nodedrop-candidate:[a-z0-9.-]+)$/);
    const override = join(folder, "smoke.yml");
    for (const file of ["docker-compose.published.yml", join(folder, "docker-compose.yml")]) {
      const project = "ndinstall" + randomBytes(8).toString("hex");
      writeFileSync(override, [
        "services:", "  postgres:", "    container_name: " + project + "-pg", "    healthcheck:", "      interval: 3s",
        "  redis:", "    container_name: " + project + "-redis", "    healthcheck:", "      interval: 3s",
        "  nodedrop:", "    container_name: " + project + "-api",
        "    ports: !override []", "    image: " + image, "    pull_policy: never",
        "    environment:", "      GENERATE_NODE_EMBEDDINGS: 'false'",
        "    healthcheck:", "      interval: 3s",
        "networks:", "  default:", "    internal: true", "",
      ].join("\n"));
      const args = ["compose", "--env-file", join(folder, ".env"), "-p", project, "-f", file, "-f", override];
      const compose = (...cmd) => execFileSync("docker", [...args, ...cmd], {
        timeout: 160000, encoding: "utf8", stdio: ["ignore","pipe","inherit"],
        env: { ...process.env, PUBLIC_URL: get("PUBLIC_URL"), DISABLE_REGISTRATION: "true",
          ...Object.fromEntries(["POSTGRES_PASSWORD","BETTER_AUTH_SECRET","CREDENTIAL_ENCRYPTION_KEY","JWT_SECRET"].map(k => [k,get(k)])) },
      });
      try {
        compose("up","--no-build","--wait","--wait-timeout","120");
        const health = JSON.parse(compose("exec","-T","nodedrop","curl","-fsS","http://127.0.0.1:5678/health"));
        assert.equal(health.status,"ok");
        assert.ok(health.nodes.registered_count > 0);
        assert.equal(health.queue?.status,"ok");
        assert.equal(health.worker?.status,"running");
        console.log("PASS hybrid boot", file === "docker-compose.published.yml" ? "published" : "generated", health.revision, health.nodes.registered_count);
      } finally {
        compose("down","--volumes","--timeout","15");
      }
    }
  }
  assert.equal((await generate()).code, 1);
  assert.ok(read(".env") === env);
  console.log("PASS installer configuration, unique secrets and overwrite protection");
} finally {
  for (const file of ["README.md", ".env", "docker-compose.yml", "smoke.yml"]) {
    try { unlinkSync(join(folder, file)); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  rmdirSync(folder);
}
