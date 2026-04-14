#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { KumaClient } = require("../lib/kuma-client");
const { dumpBackup } = require("../lib/dump");
const { loadEndpoint } = require("../lib/config");

function parseArgs(argv) {
  const args = { output: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o" || a === "--output") args.output = argv[++i];
    else if (a === "-h" || a === "--help") args.help = true;
  }
  return args;
}

function usage() {
  console.log(`Usage: kuma-export [options]

Reads SRC_URL / SRC_USERNAME / SRC_PASSWORD / SRC_TOKEN from .env and writes a
backup JSON file containing monitors, notifications, proxies, docker hosts,
maintenances and status pages.

Options:
  -o, --output <file>   Output path (default: ./backup-<host>-<timestamp>.json)
  -h, --help            Show this help
`);
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) { usage(); return; }

  const ep = loadEndpoint("SRC");
  const client = new KumaClient(ep.url);
  console.log(`connecting to ${ep.url} ...`);
  await client.connect();
  await client.login(ep.username, ep.password, ep.token);
  console.log(`logged in as ${ep.username}, dumping ...`);

  const backup = await dumpBackup(client);
  client.close();

  const host = new URL(ep.url).hostname.replace(/[^a-z0-9.-]/gi, "_");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const out = args.output || path.join(process.cwd(), `backup-${host}-${stamp}.json`);
  fs.writeFileSync(out, JSON.stringify(backup, null, 2));

  const monitorCount = Object.keys(backup.monitorList).length;
  console.log(`\nwrote ${out}`);
  console.log(`  monitors:      ${monitorCount}`);
  console.log(`  notifications: ${backup.notificationList.length}`);
  console.log(`  proxies:       ${backup.proxyList.length}`);
  console.log(`  docker hosts:  ${backup.dockerHostList.length}`);
}

main().catch((e) => {
  console.error("export failed:", e.message);
  process.exit(1);
});
