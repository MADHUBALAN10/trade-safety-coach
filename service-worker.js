// Makes the app work offline. It stores only the app's files; his trades stay in localStorage.
// RAISE THIS NUMBER ON EVERY RELEASE, or phones keep the old version.
const CACHE = "tsc-v3";

const FILES = [
  "./",
  "style.css",
  "app.js",
  "logic.js",
  "manifest.json",
  "icon-192.png",
  "icon-512.png",
];

// First visit, or a new version: save a copy of every file. If one fails, none are used.
// "reload" skips the browser's own cache, so we never save an old file as the new version.
self.addEventListener("install", (event) => {
  const requests = FILES.map((file) => new Request(file, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

// A new version starts only after the app is fully closed, so old and new files never mix.
// Then older copies are deleted. "tsc-" makes sure we only delete our own.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names.filter((name) => name.startsWith("tsc-") && name !== CACHE).map((name) => caches.delete(name)),
      ),
    ),
  );
});

// Every file request: use the saved copy, and go to the network only if there isn't one.
self.addEventListener("fetch", (event) => {
  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(event.request, { ignoreSearch: true }))
      .then((saved) => saved ?? fetch(event.request)),
  );
});
