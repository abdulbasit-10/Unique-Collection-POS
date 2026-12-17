const CACHE = "uc-offline-counter-v7";
const pages = ["index.html", "counter.css", "counter.js", "print-client.js", "messages.js"].map((name) => new URL(name, self.registration.scope).href);
self.addEventListener("install", (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(pages)).then(() => self.skipWaiting())));
self.addEventListener("activate", (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(
  keys.filter((key) => key.startsWith("uc-offline-counter-") && key !== CACHE).map((key) => caches.delete(key))
)).then(() => self.clients.claim())));
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !pages.includes(event.request.url)) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request).then((response) => response ?? Response.error())));
});
