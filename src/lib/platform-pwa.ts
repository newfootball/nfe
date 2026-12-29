// Version this name whenever the offline document or precached assets change.
export const PLATFORM_CACHE = "nfe-start-public-v5";
const PUBLIC_ASSETS = [
	"/offline.html",
	"/logo.svg",
	"/logo.webp",
	"/icons/192.png",
	"/icons/512.png",
] as const;

export const offlineDocument = `<!doctype html>
<html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Hors connexion / Offline · NFE</title>
<style>body{font:1.125rem system-ui,sans-serif;max-width:40rem;margin:10vh auto;padding:1.5rem;line-height:1.6;color:#171717;background:#fff}a{color:#174497}a:focus-visible{outline:3px solid #174497;outline-offset:4px}@media(prefers-color-scheme:dark){body{background:#171717;color:#fafafa}a{color:#a8c7ff}}</style>
<main><img src="/icons/192.png" width="72" height="72" alt=""><h1>Tu es hors connexion</h1>
<p>Reconnecte-toi pour consulter NFE. Aucune donnée de compte n’est disponible hors ligne.</p>
<p><a href="/fr">Réessayer en français</a></p>
<section lang="en"><h2>You are offline</h2><p>Reconnect to use NFE. Account data is unavailable offline.</p>
<p><a href="/en">Retry in English</a></p></section></main></html>`;

// No runtime cache writes. In particular, never match paths by extension:
// signed/private media and RPC can look like otherwise public files.
export const serviceWorker = `"use strict";
const CACHE = ${JSON.stringify(PLATFORM_CACHE)};
const PUBLIC = ${JSON.stringify(PUBLIC_ASSETS)};
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const path of PUBLIC) {
      const response = await fetch(path, {cache: "no-store", credentials: "omit", redirect: "error"});
      if (!response.ok) throw new Error("Public offline asset unavailable");
      await cache.put(path, response);
    }
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    // This dedicated app origin owns its CacheStorage. Purge legacy Workbox,
    // Next HTML, images and signed URLs before claiming any existing tabs.
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  // Native media transport owns cross-origin Range requests and signed URLs.
  // Re-fetching an opaque media response here can turn a partial request into
  // a full download and consume a short capability before seeking completes.
  if (url.origin !== self.location.origin) return;
  if (request.method !== "GET") return;
  // Vite emits content-hashed JS, CSS and fonts under /assets with an immutable
  // HTTP cache policy; leave them to the browser cache instead of re-fetching.
  if (url.pathname.startsWith("/assets/") && request.mode !== "navigate") return;
  // Sized covers and avatars carry a short private HTTP cache policy and an
  // ETag; bypassing it would download every image again on every view.
  if (request.destination === "image" && url.searchParams.has("w") && /^\\/(?:media|post-media)\\//.test(url.pathname)) return;
  if (!url.search && PUBLIC.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(url.pathname)).then(response => response || fetch(request, {cache: "no-store"})));
    return;
  }
  // Network only, bypassing HTTP cache too; never fall back to cached HTML.
  // Navigations reuse the preload request the browser started in parallel.
  event.respondWith((async () => {
    if (request.mode === "navigate") {
      const preloaded = await event.preloadResponse;
      if (preloaded) return preloaded;
    }
    return fetch(request, {cache: "no-store"});
  })().catch(async () => {
    if (request.mode !== "navigate") return Response.error();
    const offline = await (await caches.open(CACHE)).match("/offline.html");
    return offline ? new Response(await offline.text(), {status: 503, headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store"}}) : Response.error();
  }));
});
// Web Push: the payload names the notification type and actor, never content.
// Only same-origin relative paths are opened on click.
const samePath = value => {
  if (typeof value !== "string" || !value.startsWith("/")) return false;
  try { return new URL(value, self.location.origin).origin === self.location.origin; } catch { return false; }
};
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  const title = typeof data.title === "string" && data.title ? data.title : "NFE";
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === "string" ? data.body : "",
    icon: "/icons/192.png",
    badge: "/icons/96.png",
    tag: typeof data.tag === "string" ? data.tag : undefined,
    data: {url: samePath(data.url) ? data.url : "/"},
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const path = samePath(event.notification.data && event.notification.data.url) ? event.notification.data.url : "/";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    for (const client of await self.clients.matchAll({type: "window", includeUncontrolled: true})) {
      if (client.url === target && "focus" in client) return client.focus();
    }
    return self.clients.openWindow(target);
  })());
});`;

export const platformManifest = {
	id: "/",
	name: "New Football Experience",
	short_name: "NFE",
	description: "La communauté du football / The football community",
	start_url: "/",
	scope: "/",
	display: "standalone",
	background_color: "#ffffff",
	theme_color: "#FACC15",
	lang: "fr",
	icons: (["any", "maskable"] as const).flatMap((purpose) =>
		[192, 512].map((size) => ({
			src: `/icons/${purpose === "any" ? "" : "maskable-"}${size}.png`,
			sizes: `${size}x${size}`,
			type: "image/png",
			purpose,
		})),
	),
};
