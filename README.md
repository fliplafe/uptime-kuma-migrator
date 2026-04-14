# uptime-kuma-migrator

Export, import and migrate [Uptime Kuma](https://github.com/louislam/uptime-kuma)
2.x configuration over Socket.IO.

The native **Backup / Restore** UI was removed from Uptime Kuma starting with
version 2.0, so you can no longer restore a JSON backup from the settings page.
This project gives you a tiny CLI that talks to the same Socket.IO API the
official web UI uses, and:

- **`kuma-export`** — dumps monitors, notifications, proxies, docker hosts,
  maintenances and status pages from a running instance into a JSON file.
- **`kuma-import`** — pushes a JSON file into a running instance.
- **`kuma-migrate`** — does both in-memory: source → destination, no file
  written to disk.

It supports backup files produced by older Uptime Kuma versions (1.x native
backups) as well as files produced by `kuma-export` itself.

## Why does this exist

If you upgraded from Uptime Kuma 1.x to 2.x and only kept the JSON backup —
not the SQLite/MariaDB file — you cannot use the official UI to restore. The
internals are still there, but only as low-level Socket.IO events
(`add`, `addNotification`, `addProxy`, …). This tool wraps those events with:

- **two-pass monitor creation** so parent groups can be reattached after every
  monitor has been re-created with a new ID,
- **notification ID remapping** so each monitor still gets its alerts,
- **dedup by name** for notifications, proxies and docker hosts so re-running
  the import does not produce duplicates,
- **automatic schema-drift recovery**: if the running build complains about
  `Unknown column 'foo'` it strips that field and retries, then remembers the
  bad field for every subsequent monitor in the same run.

## Compatibility

- Node.js ≥ 18
- Tested against Uptime Kuma **2.2.1**. Should work on any 2.x build that
  exposes `add`, `editMonitor`, `addNotification`, `addProxy`, `addDockerHost`
  and `getMonitorList` on its Socket.IO endpoint (i.e. all 2.x versions so
  far).
- Reads native Uptime Kuma 1.x backup JSON files.

## Install

```bash
git clone https://github.com/fliplafe/uptime-kuma-migrator.git
cd uptime-kuma-migrator
npm install
cp .env.example .env
# edit .env with your instance URL and credentials
```

## Configuration

All credentials live in `.env` (loaded via `dotenv`, never committed). Two
endpoints are supported:

| variable        | used by             | description                          |
|-----------------|---------------------|--------------------------------------|
| `SRC_URL`       | `export`, `migrate` | Source instance, e.g. `http://10.0.0.5:3001` |
| `SRC_USERNAME`  | `export`, `migrate` | Source login                         |
| `SRC_PASSWORD`  | `export`, `migrate` | Source password                      |
| `SRC_TOKEN`     | optional            | 2FA token if enabled                 |
| `DST_URL`       | `import`, `migrate` | Destination instance                 |
| `DST_USERNAME`  | `import`, `migrate` | Destination login                    |
| `DST_PASSWORD`  | `import`, `migrate` | Destination password                 |
| `DST_TOKEN`     | optional            | 2FA token if enabled                 |

## Usage

### Export a backup to disk

```bash
npm run export
# or with a custom output path:
node bin/export.js -o ./backups/prod.json
```

### Import a backup file

```bash
npm run import -- ./backups/prod.json
# or
node bin/import.js -f ./backups/prod.json
```

You can also feed it a native 1.x Uptime Kuma backup directly:

```bash
node bin/import.js -f ./uptime-kuma-backup-2025-04-13.json
```

### Migrate one instance into another

```bash
npm run migrate
```

This reads `SRC_*` and `DST_*` from `.env`, dumps everything from the source
in-memory, and writes it to the destination. Nothing touches your disk.

### As a library

```js
const { KumaClient } = require("uptime-kuma-migrator");
const { dumpBackup } = require("uptime-kuma-migrator/lib/dump");
const { restoreBackup } = require("uptime-kuma-migrator/lib/restore");

const client = new KumaClient("http://kuma.local:3001");
await client.connect();
await client.login("admin", "secret");
const backup = await dumpBackup(client);
client.close();
```

## Caveats

- **Heartbeats / history are not exported.** Only configuration is. If you
  need historical uptime data, copy the database file the old-fashioned way.
- **Status pages and maintenances are dumped but not yet re-imported** —
  patches welcome.
- **Re-running `import` against a non-empty target will create duplicate
  monitors.** Notifications/proxies/docker hosts are deduped by name, monitors
  are not (Uptime Kuma allows monitors with identical names).
- **Encrypted credentials inside monitors (oauth secrets, basic-auth
  passwords, TLS keys) are exported as-is.** Treat backup files as secrets.
- **The script never deletes anything** on either side.

## Security

Backup files contain hostnames, URLs, request headers, basic-auth
credentials, OAuth client secrets and TLS keys for everything you monitor.
Treat them with the same care as a `.env` file:

- The repo's `.gitignore` excludes `*.backup.json`, `backup-*.json` and
  `uptime-kuma-backup-*.json` by default. Keep that pattern.
- Never paste a backup into a chat, gist or pastebin without redacting it.
- The `.env` file is gitignored. Only `.env.example` ships with the repo.

## License

[MIT](./LICENSE)
