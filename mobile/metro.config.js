const { getDefaultConfig } = require("expo/metro-config");
const { execFile } = require("node:child_process");
const path = require("node:path");
const config = getDefaultConfig(__dirname);
const root = path.resolve(__dirname, "..");
config.watchFolders = [...config.watchFolders, path.join(root, "packages/domain")];
function snapshotReader(ttl, ...args) {
  let pending,
    cached,
    expires = 0;
  return async function read() {
    if (Date.now() < expires) return cached;
    if (!pending) {
      pending = new Promise((resolve) => {
        execFile(
          path.join(root, ".venv", "Scripts", "python.exe"),
          [path.join(root, "deploy", "mobile_read.py"), ...args],
          { windowsHide: true, timeout: 11000 },
          (err, stdout) => {
            cached = err ? null : stdout;
            expires = Date.now() + (err ? 3000 : ttl);
            pending = null;
            resolve(cached);
          },
        );
      });
    }
    return pending;
  };
}
const readStation = snapshotReader(55000);
const readDust = snapshotReader(7000, "--dust");
// All clients share one fixed snapshot. Never forward user text or DB options.
const clients = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [ip, limit] of clients) if (limit.until < now) clients.delete(ip);
}, 60000).unref();
// Keep the cached JSON current, independently of requests from phones.
const refresh = setInterval(() => {
  readStation()
    .then((raw) => {
      if (!raw) {
        console.warn("node01: station feed unavailable");
        return;
      }
      const snap = JSON.parse(raw);
      if (!snap.latest || Date.now() - Date.parse(snap.latest.time) > 900000)
        console.warn("node01: stale sensor");
      if (
        !snap.forecasts.length ||
        Date.now() - Date.parse(snap.forecasts[0].issued) > 7200000
      )
        console.warn("node01: stale forecasts");
    })
    .catch(() => console.warn("node01: cannot refresh station snapshot"));
}, 60000);
refresh.unref();
const previous = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) => {
  require("./dustPush.cjs").startDustPush(readDust);
  const next = previous ? previous(middleware, server) : middleware;
  return async (req, res, done) => {
    const dust = req.url === "/station/node01/dust";
    const day = /^\/station\/node01\?day=(\d{4}-\d{2}-\d{2})$/.exec(
      req.url,
    )?.[1];
    if (
      (!day && !dust && req.url !== "/station/node01") ||
      req.method !== "GET"
    )
      return next(req, res, done);
    const ip = req.socket.remoteAddress;
    let limit = clients.get(ip);
    if (!limit || limit.until < Date.now()) {
      limit = { count: 0, until: Date.now() + 60000 };
      clients.set(ip, limit);
    }
    if (++limit.count > 90) {
      res.writeHead(429);
      return res.end();
    }
    const data = day
      ? await snapshotReader(0, "--day", day)()
      : await (dust ? readDust() : readStation());
    res.writeHead(data ? 200 : 503, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(data || '{"error":"station unavailable"}');
  };
};
module.exports = config;
