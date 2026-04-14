#!/usr/bin/env node
const { KumaClient } = require("../lib/kuma-client");
const { dumpBackup } = require("../lib/dump");
const { restoreBackup } = require("../lib/restore");
const { loadEndpoint } = require("../lib/config");

function usage() {
  console.log(`Usage: kuma-migrate

Reads SRC_* and DST_* from .env, dumps everything from the source instance
in-memory and restores it to the destination. No file is written. Use
kuma-export instead if you want a file on disk.
`);
}

async function main() {
  if (process.argv.includes("-h") || process.argv.includes("--help")) {
    usage(); return;
  }

  const src = loadEndpoint("SRC");
  const dst = loadEndpoint("DST");

  if (src.url === dst.url) {
    console.error("error: SRC_URL and DST_URL are identical, refusing to migrate to itself.");
    process.exit(1);
  }

  console.log(`source:      ${src.url}`);
  console.log(`destination: ${dst.url}\n`);

  const srcClient = new KumaClient(src.url);
  await srcClient.connect();
  await srcClient.login(src.username, src.password, src.token);
  console.log(`[src] logged in, dumping ...`);
  const backup = await dumpBackup(srcClient);
  srcClient.close();
  console.log(`[src] dumped: monitors=${Object.keys(backup.monitorList).length} notifications=${backup.notificationList.length}\n`);

  const dstClient = new KumaClient(dst.url);
  await dstClient.connect();
  await dstClient.login(dst.username, dst.password, dst.token);
  console.log(`[dst] logged in, restoring ...\n`);
  const stats = await restoreBackup(backup, dstClient);
  dstClient.close();

  console.log(`\n=== migration summary ===`);
  console.log(`monitors:      created=${stats.monitors.created} parented=${stats.monitors.parented} failed=${stats.monitors.failed}`);
  console.log(`notifications: created=${stats.notifications.created} reused=${stats.notifications.reused} failed=${stats.notifications.failed}`);
  console.log(`proxies:       created=${stats.proxies.created} reused=${stats.proxies.reused} failed=${stats.proxies.failed}`);
  console.log(`docker hosts:  created=${stats.dockerHosts.created} reused=${stats.dockerHosts.reused} failed=${stats.dockerHosts.failed}`);
  if (stats.failures.length) {
    console.log(`\nfailures:`);
    for (const f of stats.failures) console.log(`  [${f.kind}] ${f.name}: ${f.error}`);
    process.exit(2);
  }
}

main().catch((e) => {
  console.error("migrate failed:", e.message);
  process.exit(1);
});
