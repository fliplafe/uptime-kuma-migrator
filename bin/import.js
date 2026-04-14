#!/usr/bin/env node
const fs = require("fs");
const { KumaClient } = require("../lib/kuma-client");
const { restoreBackup } = require("../lib/restore");
const { loadEndpoint } = require("../lib/config");

function parseArgs(argv) {
  const args = { file: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-f" || a === "--file") args.file = argv[++i];
    else if (a === "-h" || a === "--help") args.help = true;
    else if (!a.startsWith("-") && !args.file) args.file = a;
  }
  return args;
}

function usage() {
  console.log(`Usage: kuma-import <backup.json>

Reads DST_URL / DST_USERNAME / DST_PASSWORD / DST_TOKEN from .env and imports
the given backup file. Notifications/proxies/docker hosts are deduplicated by
name; monitors are always added (so re-running on the same target produces
duplicates — make sure the destination is empty or expect dupes).

Options:
  -f, --file <path>   Backup JSON file to import (positional also accepted)
  -h, --help          Show this help
`);
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help || !args.file) { usage(); process.exit(args.help ? 0 : 1); }

  if (!fs.existsSync(args.file)) {
    console.error(`error: file not found: ${args.file}`);
    process.exit(1);
  }
  const backup = JSON.parse(fs.readFileSync(args.file, "utf-8"));

  const ep = loadEndpoint("DST");
  const client = new KumaClient(ep.url);
  console.log(`connecting to ${ep.url} ...`);
  await client.connect();
  await client.login(ep.username, ep.password, ep.token);
  console.log(`logged in as ${ep.username}, restoring ...\n`);

  const stats = await restoreBackup(backup, client);
  client.close();

  console.log(`\n=== summary ===`);
  console.log(`notifications: created=${stats.notifications.created} reused=${stats.notifications.reused} failed=${stats.notifications.failed}`);
  console.log(`proxies:       created=${stats.proxies.created} reused=${stats.proxies.reused} failed=${stats.proxies.failed}`);
  console.log(`docker hosts:  created=${stats.dockerHosts.created} reused=${stats.dockerHosts.reused} failed=${stats.dockerHosts.failed}`);
  console.log(`monitors:      created=${stats.monitors.created} parented=${stats.monitors.parented} failed=${stats.monitors.failed}`);
  if (stats.failures.length) {
    console.log(`\nfailures:`);
    for (const f of stats.failures) console.log(`  [${f.kind}] ${f.name}: ${f.error}`);
    process.exit(2);
  }
}

main().catch((e) => {
  console.error("import failed:", e.message);
  process.exit(1);
});
