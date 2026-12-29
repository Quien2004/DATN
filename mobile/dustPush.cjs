// Server only. The phone token never travels through the public LAN API.
const fs = require("node:fs");
const path = require("node:path");

function createMonitor(send, now = Date.now) {
  let active = false, normalSince, retryAt = 0;
  return async (event) => {
    const time = now();
    if (event?.status === "normal") {
      normalSince ??= time;
      if (time - normalSince >= 60000) active = false;
      return;
    }
    normalSince = undefined;
    if (event?.status !== "alert" || active || time < retryAt) return;
    retryAt = time + 30000;
    await send(event);
    active = true;
  };
}

function startDustPush(readDust) {
  const file = path.resolve(__dirname, "../deploy/private/dust-expo-token");
  const monitor = createMonitor(async (event) => {
    const token = fs.readFileSync(file, "utf8").trim();
    if (!/^Expo(nent)?PushToken\[[\w-]+\]$/.test(token)) throw Error();
    const headers = { "Content-Type": "application/json" };
    if (process.env.EXPO_ACCESS_TOKEN)
      headers.Authorization = "Bearer " + process.env.EXPO_ACCESS_TOKEN;
    const response = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        to: token, priority: "high", sound: "default", ttl: 60, channelId: "dust",
        title: event.spike ? "Bụi tăng đột biến tại node01" : "Nồng độ bụi cao tại node01",
        body: "PM2.5 " + event.pm25 + " · PM10 " + event.pm10 + " µg/m³. Mở Nhịp Thở để xem số đo mới.",
      }),
    });
    if (!response.ok) throw Error();
    const { data } = await response.json();
    const ticket = Array.isArray(data) ? data[0] : data;
    if (ticket?.status !== "ok") throw Error();
    console.info("node01: Expo accepted dust alert", ticket.id);
  });
  let busy = false;
  setInterval(async () => {
    if (busy || !fs.existsSync(file)) return;
    busy = true;
    try {
      await monitor(JSON.parse(await readDust()));
    } catch {
      console.warn("node01: cannot process dust notification");
    } finally {
      busy = false;
    }
  }, 10000).unref();
}
module.exports = { createMonitor, startDustPush };
