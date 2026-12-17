# Deploy on Render

The app is one Next.js web service. The database and uploads live on a Render
persistent disk, so they survive deploys and restarts.

## Cost

- Starter web service: $7 per month.
- Disk: 10 GB, about $2.50 per month.

A free Render service cannot attach a disk. Do not use it for real data: Render
deletes local files on each deploy, restart and idle spin-down.

## Steps

1. Push this folder to a Git repository (GitHub or GitLab), branch `main`.
2. In Render, click **New > Blueprint**, choose the repository, and apply it.
   Render reads `render.yaml` and creates the service, the disk and the
   environment variables.
3. Set the values that `render.yaml` marks as `sync: false`:
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD` — the first administrator sign-in.
     Use a password of 8 or more characters.
   - `ORG_PHONE` — the venue phone number. It is empty until you set it.
   - `RESEND_API_KEY` for real email.
   - `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` for card payments.
   `SESSION_SECRET` is generated for you.
4. Wait for the first deploy. Open the `onrender.com` address.
   The first start makes a clean database: your venue, the contract template,
   the email templates and one administrator. There are no demo bookings,
   customers or spaces. Add your spaces and rates in **Settings > Pricing and
   spaces**.
   If you did not set `ADMIN_PASSWORD`, the first start makes a random password
   and prints it once in the Render **Logs** tab, in a line that starts with
   `[seed]`.

   To change or reset the administrator sign-in later, edit `ADMIN_EMAIL` and
   `ADMIN_PASSWORD` in the Render **Environment** tab and save. Render deploys
   again, and the app sets that sign-in on start. If the email has no account
   yet, the app makes a new administrator with that email. The app writes only
   when the email or password changes, so a later password change in the app is
   kept.
5. In **Settings > Organisation**, set the portal base address to the live
   address. Contract and portal links in emails use this value. Also fill in
   the cancellation policy and renter rules, and check the tax and discount
   values.
6. Add your own domain in **Settings > Custom Domains** and point the DNS
   records as Render shows.

## Data on disk

`DATA_DIR` is `/var/data` in `render.yaml`. The app writes:

- `/var/data/venueflow.db` — the database.
- `/var/data/uploads/` — uploaded insurance and document files.
- `/var/data/backups/` — one copy per day, newest 14 kept.

Locally, `DATA_DIR` is empty, so the app uses `./data`. The local database
still has demo data. `SEED_DEMO` is not set locally, so a new local database
also gets demo data. To try the clean start locally, delete `data/venueflow.db`
and start with `SEED_DEMO=0 ADMIN_EMAIL=you@example.org ADMIN_PASSWORD=yourpassword`.

## Backups

The web process writes a backup once a day, 10 seconds after start and then
every hour if the newest copy is more than a day old. It keeps 14 copies.

A Render cron job cannot read the web service's disk, so the backup runs inside
the web service, not as a separate job.

- Change how many copies are kept with `BACKUP_KEEP`.
- Turn the daily backup off with `BACKUP_DISABLED=1`.
- Make a copy by hand:
  `DATA_DIR=/var/data npm run backup`
- Download a copy over SSH (paid services have shell access), or use
  **Settings > Data and backups** in the app for the full JSON and CSV exports.

## Things to know

- A disk allows only one instance, and each deploy has a short downtime.
- The database, uploads and backups stay on the disk across deploys. Code
  changes ship with a deploy.
- Keep `data/` out of Git. `.gitignore` already excludes the database, uploads,
  backups, screenshots and the walkthrough video.
- Sign in with the administrator account. Add staff accounts in
  **Settings > Users and roles**.
