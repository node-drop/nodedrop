import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Keep PR and publishing checks identical. Publishing adds the capacity drill.
function run(program, args) {
  return execFileSync(program, args, {
    stdio: program === "docker" ? ["ignore", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
  })?.trim();
}

export function verifyCandidate(image, release, execute = run) {
  const inspect = () => execute("docker", ["image", "inspect", image, "--format", "{{.Id}}"]);
  const id = inspect();
  if (!/^sha256:[0-9a-f]{64}$/.test(id)) throw new Error("Missing candidate image ID");
  execute(process.execPath, ["tests/installer-smoke.mjs", image]);
  execute(process.execPath, ["--test", "tests/ops.test.mjs", "tests/release-gate.test.mjs"]);
  execute(process.execPath, ["tests/database-backup-smoke.mjs"]);
  execute(process.execPath, ["tests/staging-smoke.mjs", image]);
  const checks = [[], ["--parity"], ["--wait"], ["--triggers"], ["--operations"], ["--backup"], ["--provider-cancel"], ["--interrupt"], ["--redis"], ["--schema"],
    ["--isolation"], ["--cloud"], ["--catalog"], ["--alerts"], ["--browser"], ["--marketplace", "--ui"]];
  if (release) checks.push(["--capacity"], ["--mixed"], ["--pilot"]);
  for (const flags of checks) {
    if (inspect() !== id) throw new Error("Candidate changed before testing");
    execute(process.execPath, ["tests/production-smoke.mjs", image, ...flags]);
  }
  if (inspect() !== id) throw new Error("Candidate changed during testing");
  return id;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const id = verifyCandidate("nodedrop-candidate:local", process.argv.includes("--release"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "image_id=" + id + "\n");
  console.log("Verified image", id);
}
