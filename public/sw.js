// Shows notifications sent by DeltaPro. It stores no pages, so nobody sees old or private data offline.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let note = {};
  try { note = e.data.json(); } catch { /* an empty message still has to show something */ }
  e.waitUntil(self.registration.showNotification(note.title || "DeltaPro", { body: note.body || "You have a new notification.", icon: "/icon-192.png", tag: note.id }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(open => (open.length ? open[0].focus() : self.clients.openWindow("/dashboard"))));
});
