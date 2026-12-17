import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, db } from "./db";

/**
 * Daily database backups.
 *
 * The database is one SQLite file, so a backup is a full copy. Copies go to
 * <DATA_DIR>/backups, which sits on the same persistent disk as the database.
 * Only the app writes there: a separate Render cron job cannot read the disk.
 */
export const BACKUP_DIR = path.join(DATA_DIR, "backups");

const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP || 14));
const DAY_MS = 24 * 60 * 60 * 1000;

export function listBackups(): string[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((name) => name.startsWith("venueflow-") && name.endsWith(".db"))
    .sort()
    .map((name) => path.join(BACKUP_DIR, name));
}

export function newestBackupAgeMs(): number | null {
  const files = listBackups();
  if (files.length === 0) return null;
  const newest = files[files.length - 1];
  return Date.now() - fs.statSync(newest).mtimeMs;
}

/** Write one consistent copy of the database and keep the newest KEEP files. */
export function runBackup(): string {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/:/g, "-").slice(0, 19);
  const file = path.join(BACKUP_DIR, `venueflow-${stamp}.db`);
  if (fs.existsSync(file)) return file;
  db.prepare("VACUUM INTO ?").run(file);
  fs.chmodSync(file, 0o600);
  const files = listBackups();
  for (const old of files.slice(0, Math.max(0, files.length - KEEP))) {
    fs.unlinkSync(old);
  }
  return file;
}

/** Back up only when the newest copy is missing or older than a day. */
export function backupIfDue(): string | null {
  const age = newestBackupAgeMs();
  if (age !== null && age < DAY_MS) return null;
  const file = runBackup();
  console.log(`[backup] wrote ${file}`);
  return file;
}

/** Start the hourly check that writes at most one backup per day. */
export function startDailyBackup(): void {
  const store = globalThis as unknown as { __vfBackupTimer?: NodeJS.Timeout };
  if (store.__vfBackupTimer) return;
  const tick = (): void => {
    try {
      backupIfDue();
    } catch (err) {
      console.error("[backup] failed:", err);
    }
  };
  const first = setTimeout(tick, 10_000);
  first.unref();
  const timer = setInterval(tick, 60 * 60 * 1000);
  timer.unref();
  store.__vfBackupTimer = timer;
}
