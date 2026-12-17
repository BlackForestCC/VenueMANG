/**
 * Runs once when the Next.js server starts (not during a build).
 * Starts the daily database backup and the automatic rental reminders. These
 * live in the web process because a Render cron job cannot read the web
 * service's persistent disk.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.BACKUP_DISABLED !== "1") {
    const { startDailyBackup } = await import("./lib/backup");
    startDailyBackup();
  }
  if (process.env.REMINDERS_DISABLED !== "1") {
    const { startReminderJob } = await import("./lib/reminders");
    startReminderJob();
  }
}
