/*
What the browser can and cannot do about notifications, and the few steps to
turning them on.

The rules are here rather than in the component for the usual reason, and there
is more of a reason than usual: what a browser supports is four separate
questions, the answers differ per platform, and the screen has to say something
different for each. Pretending otherwise produces the thing every site with a
bell icon does — asking for permission that cannot be granted, and then showing
a toggle that silently does nothing.

The one platform rule worth knowing: iOS grants push only to a web app that has
been added to the Home Screen. Not to Safari, not to Chrome on iOS — which is
Safari underneath. So on an iPhone the honest answer before installing is "add
this to your home screen first", and `pushSupport` is what says so.
*/

/*
Whether notifications can be turned on here, and if not, why.

  - `ready`       — everything is in place; asking is worth doing.
  - `needsInstall`  — iOS, not installed. Push is real but out of reach until
                      the app is on the home screen.
  - `inAppBrowser`  — a social webview. Service workers are unavailable, and
                      the app already has a banner telling people to open it in
                      a real browser.
  - `denied`      — permission was refused. Nothing in the page can reopen that
                    prompt; it is a browser setting now, so the screen says so
                    rather than offering a button that does nothing.
  - `unsupported` — no service worker or no push API at all.
*/
export type PushSupport =
  "ready" | "needsInstall" | "inAppBrowser" | "denied" | "unsupported";

export interface PushEnvironment {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotifications: boolean;
  permission: NotificationPermission | null;
  isIos: boolean;
  // Running as an installed app rather than in a browser tab.
  isStandalone: boolean;
  isInAppBrowser: boolean;
}

/*
Read from the environment, as a value, so every branch below is testable
without a browser.

Written as one function rather than inline checks because the checks are not
independent: `isIos && !isStandalone` is the interesting case, and it is easy
to get wrong by testing them in two different places.
*/
export function pushSupport(environment: PushEnvironment): PushSupport {
  const {
    hasServiceWorker,
    hasPushManager,
    hasNotifications,
    permission,
    isIos,
    isStandalone,
    isInAppBrowser,
  } = environment;

  // Before the capability checks: a webview has no service worker, and
  // "unsupported" would send somebody looking for a browser setting that is
  // not the problem.
  if (isInAppBrowser) {
    return "inAppBrowser";
  }

  /*
  iOS before the support checks too, and for the same reason.

  An iPhone in Safari reports no `PushManager` at all until the app is
  installed, so the capability checks below would call it unsupported — which
  is wrong, and worse, it is discouraging about something that works as soon as
  somebody adds it to their home screen.
  */
  if (isIos && !isStandalone) {
    return "needsInstall";
  }

  if (!hasServiceWorker || !hasPushManager || !hasNotifications) {
    return "unsupported";
  }

  // Refused. A page cannot ask again — the prompt is spent — so the only
  // honest thing is to say where the setting lives.
  if (permission === "denied") {
    return "denied";
  }

  return "ready";
}

/*
The environment, read from the browser.

Kept apart from `pushSupport` so the rules above take a value: this is the half
that cannot be unit tested, and it is deliberately nothing but reads.
*/
/*
Whether this is an iPhone or an iPad, which decides whether the app has to be
installed before notifications are possible at all.

Not the user-agent alone: since iPadOS 13 an iPad in Safari reports itself as a
Macintosh, and there is no string in it that says otherwise. The giveaway is
that it has a touch screen — a real Mac reports one touch point at most, a
Mac-shaped iPad reports five. Without this an iPad is told its browser cannot
receive notifications, when the truth is that it can as soon as somebody adds
the app to the home screen.
*/
export function isIosDevice(
  userAgent: string,
  maxTouchPoints: number,
): boolean {
  if (/iphone|ipad|ipod/i.test(userAgent)) {
    return true;
  }

  return /macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

export function readPushEnvironment(
  isInAppBrowser: boolean,
): PushEnvironment | null {
  if (typeof window === "undefined") {
    return null;
  }

  return {
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    hasNotifications: "Notification" in window,
    permission: "Notification" in window ? Notification.permission : null,
    isIos: isIosDevice(navigator.userAgent, navigator.maxTouchPoints ?? 0),
    isStandalone:
      window.matchMedia("(display-mode: standalone)").matches ||
      // iOS predates the display-mode query and uses this instead. The same
      // pair of checks the install prompt makes.
      ("standalone" in navigator &&
        (navigator as Navigator & { standalone?: boolean }).standalone ===
          true),
    isInAppBrowser,
  };
}

/*
The signing key, as the subscribe call wants it.

`applicationServerKey` takes the raw bytes of the public key, and the server
sends it base64url — which is what every VAPID tool emits and what no browser
API accepts directly. So it is decoded here, with the padding and the two
substituted characters put back first.
*/
export function base64UrlToBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url.padEnd(
    base64Url.length + ((4 - (base64Url.length % 4)) % 4),
    "=",
  );
  const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));

  /*
  Allocated and filled rather than built with `Uint8Array.from`, which answers
  with a `Uint8Array<ArrayBufferLike>` — and `applicationServerKey` will only
  take a view over a plain `ArrayBuffer`, since a shared one cannot be handed
  to the push subscription.
  */
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

/*
A subscription in the shape the backend stores.

The browser hands back a `PushSubscription` whose keys are in an ArrayBuffer,
so this is where they become the base64url strings the payload is encrypted
with. `getKey` can answer null — a subscription without keys cannot be
encrypted to, and there is nothing useful to send it — so this answers null
too rather than filing a row that could never be delivered.
*/
export interface PushKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function subscriptionKeys(
  subscription: PushSubscription,
): PushKeys | null {
  const p256dh = subscription.getKey("p256dh");
  const auth = subscription.getKey("auth");

  if (p256dh === null || auth === null) {
    return null;
  }

  return {
    endpoint: subscription.endpoint,
    p256dh: bytesToBase64Url(p256dh),
    auth: bytesToBase64Url(auth),
  };
}

export function bytesToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// Where the worker is served from. Root scope, so it can be claimed by every
// page of the app rather than only the one that registered it.
const WORKER_URL = "/sw.js";

/*
Register the worker, or hand back the registration it already has.

`register` is idempotent in browsers — registering the same script at the same
scope returns the existing worker — so this is safe to call on every visit, and
calling it on every visit is what keeps the worker updated.
*/
export async function registerWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(WORKER_URL, {
    scope: "/",
  });

  // A worker that is installing cannot be subscribed through yet.
  await navigator.serviceWorker.ready;

  return registration;
}
