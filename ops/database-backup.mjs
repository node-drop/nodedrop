import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, lstatSync, linkSync, unlinkSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

// Small installations only. Reject oversized archives before restoring anything.
const maxSize = 256 * 1024 * 1024;
const header = Buffer.from("NDPG1");
function key(hex) {
  if (!/^[a-f0-9]{64}$/i.test(hex ?? "")) throw new Error("Set a separate 32-byte BACKUP_KEY in hex");
  return Buffer.from(hex, "hex");
}
export function seal(dump, hex) {
  if (dump.length > maxSize || dump.subarray(0, 5).toString() !== "PGDMP") throw new Error("Expected a PostgreSQL custom archive up to 256 MiB");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(hex), nonce);
  cipher.setAAD(header);
  return Buffer.concat([header, nonce, cipher.update(dump), cipher.final(), cipher.getAuthTag()]);
}
export function unseal(bytes, hex) {
  if (bytes.length > maxSize + 33 || bytes.length < 38 || !bytes.subarray(0,5).equals(header)) throw new Error("Invalid archive");
  const decipher = createDecipheriv("aes-256-gcm", key(hex), bytes.subarray(5,17));
  decipher.setAAD(header);
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(17,-16)), decipher.final()]);
}

const archivePattern = /^nodedrop-(\d{13})\.ndpg$/;
function list(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && archivePattern.test(entry.name))
    .map(entry => entry.name).sort().reverse();
}

function readArchive(file, hex) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > maxSize + 33) throw new Error("Invalid backup file");
  return unseal(readFileSync(file), hex);
}

export function checkLatest(dir, hex, now = Date.now()) {
  const [name] = list(dir);
  if (!name) throw new Error("No local backup found");
  const ageMs = now - Number(archivePattern.exec(name)[1]);
  if (ageMs < 0 || ageMs >= 86400000) throw new Error("Backup outside the 24-hour recovery window");
  readArchive(join(dir, name), hex);
  return { name, ageMs };
}

// Publish only an authenticated, flushed copy. An interrupted write cannot
// become the newest snapshot or count against retention.
export function saveArchive(dir, raw, hex, keep, now = Date.now()) {
  if (!Number.isSafeInteger(keep) || keep < 1) throw new Error("Invalid retention");
  const name = "nodedrop-" + now + ".ndpg";
  if (!archivePattern.test(name)) throw new Error("Invalid timestamp");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (list(dir).some(old => old >= name)) throw new Error("Check host clock or concurrent backup");
  const file = join(dir, name);
  const temporary = file + "." + randomBytes(8).toString("hex") + ".partial";
  writeFileSync(temporary, seal(raw, hex), { mode: 0o600, flag: "wx", flush: true });
  try {
    if (!readArchive(temporary, hex).equals(raw)) throw new Error("Backup validation failed");
    linkSync(temporary, file);
  } finally {
    unlinkSync(temporary);
  }
  for (const old of list(dir).slice(keep)) unlinkSync(join(dir, old));
  return file;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { BACKUP_KEY, BACKUP_DIR, BACKUP_KEEP = "14", PGDATABASE } = process.env;
  const keep = Number(BACKUP_KEEP);
  if (!BACKUP_DIR || !PGDATABASE || !Number.isSafeInteger(keep) || keep < 1) throw new Error("Set BACKUP_DIR, PGDATABASE and positive BACKUP_KEEP");
  key(BACKUP_KEY);
  const dir = resolve(BACKUP_DIR);
  const env = { ...process.env };
  delete env.BACKUP_KEY;
  const compose = process.argv.includes("--compose");
  if (compose && (!env.COMPOSE_PROJECT_NAME || !env.COMPOSE_FILE || !/^[a-zA-Z0-9_]+$/.test(PGDATABASE))) {
    throw new Error("Set explicit Compose project, file and database");
  }
  const pg = (program, args, options) => {
    try {
      return compose
        ? execFileSync("docker", ["compose", "exec", "-T", "postgres", program,
          "-U", "postgres", "-d", PGDATABASE, ...args], { env, ...options })
        : execFileSync(program, [...args, "-d", PGDATABASE], { env, ...options });
    } catch {
      // A child process error can contain stdout with a partial plaintext dump.
      throw new Error(program + " failed. Check access, database availability and archive limits.");
    }
  };
  if (process.argv[2] === "backup") {
    const snapshot = Date.now();
    const raw = pg("pg_dump", ["--format=custom", "--no-password"], {
      maxBuffer: maxSize, stdio: ["ignore", "pipe", "ignore"],
    });
    const file = saveArchive(dir, raw, BACKUP_KEY, keep, snapshot);
    console.log("Verified encrypted backup", file);
  } else if (process.argv[2] === "check") {
    console.log(JSON.stringify(checkLatest(dir, BACKUP_KEY)));
  } else if (process.argv[2] === "restore" && /^nd_restore_[a-z0-9_]+$/.test(PGDATABASE) &&
             archivePattern.test(process.argv[3])) {
    const file = join(dir, process.argv[3]);
    const input = readArchive(file, BACKUP_KEY);
    pg("pg_restore", ["--no-password", "--single-transaction", "--no-owner", "--no-acl"],
      { input, stdio: ["pipe", "ignore", "ignore"] });
  } else throw new Error("Use backup or restore <filename> into an empty nd_restore_* database");
}
