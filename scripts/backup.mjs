#!/usr/bin/env node
// Manual backup of the SQLite database.
// Usage: DATA_DIR=/var/data node scripts/backup.mjs
// The app also writes this backup once a day by itself; this script is for a
// manual copy before a risky change.
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const dataDir = process.env.DATA_DIR || path.join(process.cwd(), "data");
const dbFile = path.join(dataDir, "venueflow.db");
const backupDir = path.join(dataDir, "backups");
const keep = Math.max(1, Number(process.env.BACKUP_KEEP || 14));

if (!fs.existsSync(dbFile)) {
  console.error(`No database at ${dbFile}.`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/:/g, "-").slice(0, 19);
const target = path.join(backupDir, `venueflow-${stamp}.db`);

if (!fs.existsSync(target)) {
  const database = new Database(dbFile);
  database.prepare("VACUUM INTO ?").run(target);
  database.close();
}
fs.chmodSync(target, 0o600);

const files = fs
  .readdirSync(backupDir)
  .filter((name) => name.startsWith("venueflow-") && name.endsWith(".db"))
  .sort();
for (const old of files.slice(0, Math.max(0, files.length - keep))) {
  fs.unlinkSync(path.join(backupDir, old));
}

console.log(`Backup written: ${target} (${fs.statSync(target).size} bytes).`);
console.log(`Copies kept: ${Math.min(files.length, keep)} of ${keep}.`);
