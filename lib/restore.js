const { KumaClient } = require("./kuma-client");

/**
 * Restore a backup object into a connected KumaClient.
 * Handles dedup of notifications/proxies/docker hosts by name/identity,
 * remaps notification IDs, and creates monitors in two passes so parents
 * can be assigned by their newly-issued IDs.
 */
async function restoreBackup(backup, client, { logger = console } = {}) {
  const stats = {
    notifications: { created: 0, reused: 0, failed: 0 },
    proxies: { created: 0, reused: 0, failed: 0 },
    dockerHosts: { created: 0, reused: 0, failed: 0 },
    monitors: { created: 0, failed: 0, parented: 0 },
    failures: [],
  };

  // 1. Notifications — dedup by name.
  const existingNotifByName = new Map(
    (client.lists.notificationList || []).map((n) => [n.name, n.id]),
  );
  const notifMap = {};
  for (const n of backup.notificationList || []) {
    if (existingNotifByName.has(n.name)) {
      notifMap[n.id] = existingNotifByName.get(n.name);
      stats.notifications.reused++;
      logger.log(`notif reused: ${n.name}`);
      continue;
    }
    try {
      notifMap[n.id] = await client.addNotification(n);
      stats.notifications.created++;
      logger.log(`notif added: ${n.name}`);
    } catch (e) {
      stats.notifications.failed++;
      stats.failures.push({ kind: "notification", name: n.name, error: e.message });
      logger.error(`notif fail: ${n.name}: ${e.message}`);
    }
  }

  // 2. Proxies — dedup by host:port.
  const proxyKey = (p) => `${p.protocol || ""}://${p.host}:${p.port}`;
  const existingProxies = new Map(
    (client.lists.proxyList || []).map((p) => [proxyKey(p), p.id]),
  );
  const proxyMap = {};
  for (const p of backup.proxyList || []) {
    const key = proxyKey(p);
    if (existingProxies.has(key)) {
      proxyMap[p.id] = existingProxies.get(key);
      stats.proxies.reused++;
      continue;
    }
    try {
      proxyMap[p.id] = await client.addProxy(p);
      stats.proxies.created++;
      logger.log(`proxy added: ${key}`);
    } catch (e) {
      stats.proxies.failed++;
      stats.failures.push({ kind: "proxy", name: key, error: e.message });
    }
  }

  // 3. Docker hosts — dedup by name.
  const existingDocker = new Map(
    (client.lists.dockerHostList || []).map((d) => [d.name, d.id]),
  );
  const dockerMap = {};
  for (const d of backup.dockerHostList || []) {
    if (existingDocker.has(d.name)) {
      dockerMap[d.id] = existingDocker.get(d.name);
      stats.dockerHosts.reused++;
      continue;
    }
    try {
      dockerMap[d.id] = await client.addDockerHost(d);
      stats.dockerHosts.created++;
      logger.log(`docker host added: ${d.name}`);
    } catch (e) {
      stats.dockerHosts.failed++;
      stats.failures.push({ kind: "dockerHost", name: d.name, error: e.message });
    }
  }

  // 4. Monitors — pass 1: create without parent.
  const monitors = Object.values(backup.monitorList || {});
  const monMap = {};
  const oldParents = {};
  for (const m of monitors) {
    const mon = { ...m };
    oldParents[m.id] = mon.parent;
    mon.parent = null;

    const remappedNotifs = {};
    for (const k of Object.keys(mon.notificationIDList || {})) {
      if (notifMap[k]) remappedNotifs[notifMap[k]] = true;
    }
    mon.notificationIDList = remappedNotifs;

    if (mon.proxyId && proxyMap[mon.proxyId]) mon.proxyId = proxyMap[mon.proxyId];
    if (mon.docker_host && dockerMap[mon.docker_host]) mon.docker_host = dockerMap[mon.docker_host];

    try {
      const res = await client.addMonitor(mon);
      monMap[m.id] = res.monitorID;
      stats.monitors.created++;
      logger.log(`monitor: ${m.name} ${m.id} -> ${res.monitorID}`);
    } catch (e) {
      stats.monitors.failed++;
      stats.failures.push({ kind: "monitor", name: m.name, error: e.message });
      logger.error(`monitor fail: ${m.name}: ${e.message}`);
    }
  }

  // 5. Monitors — pass 2: assign parents.
  for (const m of monitors) {
    const oldParent = oldParents[m.id];
    if (!oldParent) continue;
    const newId = monMap[m.id];
    const newParent = monMap[oldParent];
    if (!newId || !newParent) continue;
    try {
      const full = await client.getMonitor(newId);
      full.parent = newParent;
      await client.editMonitor(full);
      stats.monitors.parented++;
    } catch (e) {
      stats.failures.push({ kind: "monitor-parent", name: m.name, error: e.message });
    }
  }

  return stats;
}

module.exports = { restoreBackup };
