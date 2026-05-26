const { io } = require("socket.io-client");

const DEFAULT_TIMEOUT_MS = 60_000;

const snakeToCamel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

const FRONTEND_ONLY_FIELDS = [
  "id",
  "childrenIDs",
  "path",
  "pathName",
  "maintenance",
  "tags",
  "dns_last_result",
  "humanReadableInterval",
  "globalpingdnsresolvetypeoptions",
  "responsecheck",
];

class KumaClient {
  constructor(url, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    if (!url) throw new Error("KumaClient: url is required");
    this.url = url;
    this.timeoutMs = timeoutMs;
    this.socket = null;
    this.lists = {
      info: null,
      monitorList: {},
      notificationList: [],
      proxyList: [],
      dockerHostList: [],
      maintenanceList: {},
      statusPageList: {},
    };
    this._badFields = new Set();
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.socket = io(this.url, {
        transports: ["websocket"],
        reconnection: false,
        timeout: this.timeoutMs,
      });
      const onErr = (e) => reject(new Error(`connect_error: ${e.message}`));
      this.socket.once("connect_error", onErr);
      this.socket.once("connect", () => {
        this.socket.off("connect_error", onErr);
        for (const key of Object.keys(this.lists)) {
          this.socket.on(key, (data) => { this.lists[key] = data; });
        }
        resolve();
      });
    });
  }

  emit(event, ...args) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(
        () => reject(new Error(`timeout waiting for ${event}`)),
        this.timeoutMs,
      );
      this.socket.emit(event, ...args, (res) => {
        clearTimeout(t);
        resolve(res);
      });
    });
  }

  async login(username, password, token = "") {
    const res = await this.emit("login", { username, password, token });
    if (!res || !res.ok) {
      throw new Error(`login failed: ${(res && res.msg) || "unknown error"}`);
    }
    // Server pushes notification/proxy/docker lists right after login.
    await new Promise((r) => setTimeout(r, 600));
    return res;
  }

  async getMonitorList() {
    // Server pushes the actual data via the "monitorList" event; the callback
    // only returns {ok}. We trigger the push and then return the cached list.
    const before = this.lists.monitorList;
    let updated = before;
    const onPush = (data) => { updated = data; };
    this.socket.on("monitorList", onPush);
    try {
      const res = await this.emit("getMonitorList");
      if (!res || !res.ok) throw new Error("getMonitorList failed");
      // wait briefly for the push if it has not arrived yet
      const deadline = Date.now() + 5000;
      while (updated === before && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50));
      }
    } finally {
      this.socket.off("monitorList", onPush);
    }
    return updated || {};
  }

  async getMonitor(id) {
    const res = await this.emit("getMonitor", id);
    if (!res || !res.ok) throw new Error(`getMonitor(${id}) failed`);
    return res.monitor;
  }

  async getMaintenanceList() {
    const res = await this.emit("getMaintenanceList");
    if (!res || !res.ok) return {};
    return res.maintenanceList || {};
  }

  /**
   * Add or edit a monitor with auto-strip retry. The Uptime Kuma DB schema
   * occasionally lags behind the server code, causing "Unknown column" errors
   * for fields the running build does not know about. We strip those fields
   * and retry, persisting the bad-field list across calls so subsequent
   * monitors skip them immediately.
   */
  async _addOrEdit(event, monitorRaw) {
    const monitor = JSON.parse(JSON.stringify(monitorRaw));
    for (const f of FRONTEND_ONLY_FIELDS) delete monitor[f];
    for (const f of this._badFields) delete monitor[f];

    if (Array.isArray(monitor.accepted_statuscodes)) {
      monitor.accepted_statuscodes = monitor.accepted_statuscodes.map(String);
    } else {
      monitor.accepted_statuscodes = ["200-299"];
    }

    let res;
    for (let attempt = 0; attempt < 30; attempt++) {
      res = await this.emit(event, monitor);
      if (res && res.ok) return res;
      const msg = (res && res.msg) || "";
      // MySQL/MariaDB: "Unknown column 'foo' in 'field list'"
      // SQLite: "table monitor has no column named foo" (+ "SQLITE_ERROR: ..." prefix)
      const m = msg.match(/Unknown column '([a-z_]+)'/)
             || msg.match(/no column named ([a-z_]+)/);
      if (!m) break;
      const camel = snakeToCamel(m[1]);
      let removed = false;
      for (const k of [camel, m[1]]) {
        if (k in monitor) { delete monitor[k]; this._badFields.add(k); removed = true; }
      }
      if (!removed) { this._badFields.add(camel); break; }
    }
    throw new Error(`${event}(${monitorRaw.name}): ${(res && res.msg) || "unknown"}`);
  }

  addMonitor(monitor) { return this._addOrEdit("add", monitor); }
  editMonitor(monitor) { return this._addOrEdit("editMonitor", monitor); }

  async addNotification(notification) {
    const cfg = typeof notification.config === "string"
      ? JSON.parse(notification.config)
      : (notification.config || {});
    const payload = {
      name: notification.name,
      isDefault: !!notification.isDefault,
      ...cfg,
    };
    const res = await this.emit("addNotification", payload, null);
    if (!res || !res.ok) throw new Error(`addNotification(${notification.name}): ${res && res.msg}`);
    return res.id;
  }

  async addProxy(proxy) {
    const res = await this.emit("addProxy", proxy, null);
    if (!res || !res.ok) throw new Error(`addProxy: ${res && res.msg}`);
    return res.id;
  }

  async addDockerHost(host) {
    const res = await this.emit("addDockerHost", host, null);
    if (!res || !res.ok) throw new Error(`addDockerHost: ${res && res.msg}`);
    return res.id;
  }

  close() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

module.exports = { KumaClient };
