// The station feed stays network-only. Never cache old AQI as a live reading.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("push", event => {
  const msg = event.data?.json() || {};
  event.waitUntil(self.registration.showNotification("Nhịp Thở · Thanh Khê", {
    body: msg.body || "Mở ứng dụng để xem chất lượng không khí.",
    tag: msg.tag || "dust", icon: "/icon-192.png",
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type:"window", includeUncontrolled:true }).then(list => {
    const page = list.find(w => new URL(w.url).pathname === "/");
    return page ? page.navigate("/#inbox").then(client => client?.focus()) : clients.openWindow("/#inbox");
  }));
});
