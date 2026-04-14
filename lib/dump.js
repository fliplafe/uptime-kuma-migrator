const { KumaClient } = require("./kuma-client");

const SCHEMA_VERSION = "uptime-kuma-migrator/1";

/**
 * Build a backup object from a connected KumaClient. Format mirrors the
 * fields used by the legacy native Uptime Kuma backup, so it can be re-imported
 * by restoreBackup() in this same project.
 */
async function dumpBackup(client) {
  const monitorList = await client.getMonitorList();
  const maintenanceList = await client.getMaintenanceList();

  const info = client.lists.info || {};

  return {
    schema: SCHEMA_VERSION,
    version: info.version || null,
    exportDate: new Date().toISOString(),
    monitorList,
    notificationList: client.lists.notificationList || [],
    proxyList: client.lists.proxyList || [],
    dockerHostList: client.lists.dockerHostList || [],
    maintenanceList,
    statusPageList: client.lists.statusPageList || {},
    info: {
      sourceUrl: client.url,
      version: info.version || null,
      runtime: info.runtime || null,
      dbType: info.dbType || null,
    },
  };
}

module.exports = { dumpBackup, SCHEMA_VERSION };
