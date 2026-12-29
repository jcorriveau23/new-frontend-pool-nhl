/*
The service worker, which exists for one reason: a web push notification can
only be received by one.

It is deliberately not a caching worker. An offline cache over a site whose
whole content is live — scores, standings, who has picked — is a way to show
somebody yesterday's pool and let them act on it, so nothing here touches
`fetch`. If offline support is ever wanted it belongs in a considered second
worker, not bolted onto this one.

Served from `public/` rather than generated, so it is a file you can read. Note
that `src/proxy.ts` must not rewrite `/sw.js`: a worker whose script answered
with a redirect to a locale prefix is refused outright by every browser, and
the symptom is notifications that silently never arrive.
*/

// The shape `PushNotification` is serialized as, on the Rust side. These two
// are one contract; a field renamed there is a notification that arrives blank
// here.
self.addEventListener("push", (event) => {
  if (!event.data) {
    return;
  }

  let payload;
  try {
    payload = event.data.json();
  } catch {
    // A push with a body we cannot read is still a push: something happened,
    // and saying so is better than saying nothing.
    payload = {};
  }

  const title = payload.title || "slapshot.xyz";
  const options = {
    body: payload.body || "",
    icon: "/icons/icon-192.png",
    // Android draws this small and monochrome in the status bar.
    badge: "/icons/icon-192.png",
    // Where a tap goes, read back in `notificationclick` below.
    data: { url: payload.url || "/" },
    /*
    One notification per subject, replaced rather than stacked.

    A notification sent twice because a retry landed should not leave two
    identical ones on the lock screen. The tag defaults to the url, which is
    what makes two notifications about the same pool the same notification.

    Both are the sender's to choose, because the right answer differs: a
    duplicate should replace silently, while a genuine follow-up — a second
    reminder, hours later, for a date still unpicked — has to alert or it
    replaces the first one unnoticed and is worse than not sending it. So a
    notification that means to be noticed again carries its own `tag` and asks
    for `renotify`.
    */
    tag: payload.tag || payload.url || "/",
    renotify: payload.renotify === true,
  };

  // The event has to be kept alive until the notification is shown, or the
  // browser may kill the worker first and show its own "site updated in the
  // background" placeholder instead.
  event.waitUntil(self.registration.showNotification(title, options));
});

/*
A tap opens the pool it was about.

Focusing an open tab is tried before opening one: somebody who already has the
app open does not want a second copy of it, and on an installed PWA a new
window is a jarring thing to be given.
*/
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const target = new URL(
    (event.notification.data && event.notification.data.url) || "/",
    self.location.origin,
  ).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of windows) {
        // Same origin is enough to reuse: the navigation below takes it to the
        // right page, and matching the full url would open a second window for
        // somebody sitting on a different tab of the same app.
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          if (client.url !== target && "navigate" in client) {
            await client.navigate(target);
          }
          return;
        }
      }

      await self.clients.openWindow(target);
    })(),
  );
});

/*
Take over as soon as the worker is installed.

Without these two a freshly registered worker sits waiting for every tab of the
site to close before it activates, which for somebody who just pressed "turn
notifications on" means the first notification does not arrive and nothing
explains why.
*/
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
