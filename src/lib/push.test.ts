/*
What the app is willing to claim about a browser's notifications.

Four of the five answers are "not here, and here is why", and each of them puts
a different sentence on the screen. They are worth testing because the order
they are decided in is the whole of the logic: an iPhone in Safari reports no
push API at all, so checking capabilities before the platform would call it
unsupported — which is wrong, and discouraging about something that starts
working the moment somebody adds the app to their home screen.
*/

import { describe, expect, it } from "vitest";

import {
  PushEnvironment,
  base64UrlToBytes,
  bytesToBase64Url,
  isIosDevice,
  pushSupport,
} from "./push";

// A capable browser with nothing in the way: Android Chrome, or any desktop.
const CAPABLE: PushEnvironment = {
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotifications: true,
  permission: "default",
  isIos: false,
  isStandalone: false,
  isInAppBrowser: false,
};

describe("pushSupport", () => {
  it("is ready on a capable browser that has not been asked yet", () => {
    expect(pushSupport(CAPABLE)).toBe("ready");
  });

  it("is ready once permission has been granted", () => {
    // Already on. The screen shows the switch as on rather than offering to
    // ask again.
    expect(pushSupport({ ...CAPABLE, permission: "granted" })).toBe("ready");
  });

  it("asks an iPhone to install the app first", () => {
    /*
    The platform rule worth knowing: iOS grants push only to a web app on the
    home screen. Chrome on iOS is Safari underneath, so it is the same answer.
    */
    expect(
      pushSupport({
        ...CAPABLE,
        isIos: true,
        // Safari reports neither of these until the app is installed, which is
        // exactly why this is decided before the capability checks.
        hasPushManager: false,
        hasNotifications: false,
      }),
    ).toBe("needsInstall");
  });

  it("is ready on an iPhone once the app is installed", () => {
    expect(pushSupport({ ...CAPABLE, isIos: true, isStandalone: true })).toBe(
      "ready",
    );
  });

  it("names a social webview rather than calling it unsupported", () => {
    /*
    An Instagram or Facebook webview has no service worker, so the capability
    checks would say "this browser cannot receive notifications" — sending
    somebody to look for a browser setting that is not the problem. The app
    already has a banner for getting out of these.
    */
    expect(
      pushSupport({
        ...CAPABLE,
        isInAppBrowser: true,
        hasServiceWorker: false,
        hasPushManager: false,
      }),
    ).toBe("inAppBrowser");
  });

  it("puts the webview before the install prompt", () => {
    // An iPhone inside a webview is both. "Add this to your home screen" is
    // not actionable from in there, so the webview is what gets said.
    expect(pushSupport({ ...CAPABLE, isIos: true, isInAppBrowser: true })).toBe(
      "inAppBrowser",
    );
  });

  it("reports a refusal as its own state", () => {
    // The prompt is spent: no page can reopen it, so the only honest thing is
    // to say where the setting lives.
    expect(pushSupport({ ...CAPABLE, permission: "denied" })).toBe("denied");
  });

  it("is unsupported when any of the three pieces is missing", () => {
    for (const missing of [
      { hasServiceWorker: false },
      { hasPushManager: false },
      { hasNotifications: false },
    ]) {
      expect(pushSupport({ ...CAPABLE, ...missing })).toBe("unsupported");
    }
  });
});

describe("base64url conversion", () => {
  it("decodes a key the server sent", () => {
    // "hello" with no padding, which is how every VAPID key is written.
    expect([...base64UrlToBytes("aGVsbG8")]).toEqual([104, 101, 108, 108, 111]);
  });

  it("decodes the two characters base64url substitutes", () => {
    /*
    The reason this exists rather than a bare `atob`: a P-256 public key is 65
    bytes of arbitrary data, so roughly every key contains at least one byte
    pair that encodes to `-` or `_`, and `atob` rejects both.
    */
    const bytes = base64UrlToBytes("-_8");
    expect([...bytes]).toEqual([251, 255]);
  });

  it("gives a view over a plain buffer, which is what subscribing needs", () => {
    // `applicationServerKey` will not take a view over a shared buffer, and
    // the failure is a type error at the call rather than anything visible.
    expect(base64UrlToBytes("aGVsbG8").buffer).toBeInstanceOf(ArrayBuffer);
  });

  it("round-trips the keys a browser hands back", () => {
    // The other direction: the subscription's own keys arrive as buffers and
    // go to the server as base64url.
    const original = new Uint8Array([0, 1, 251, 255, 128, 64]);

    expect([...base64UrlToBytes(bytesToBase64Url(original.buffer))]).toEqual([
      ...original,
    ]);
  });

  it("writes no padding and neither substituted character", () => {
    const encoded = bytesToBase64Url(new Uint8Array([251, 255, 0]).buffer);

    expect(encoded).not.toContain("=");
    expect(encoded).not.toContain("+");
    expect(encoded).not.toContain("/");
  });
});

describe("isIosDevice", () => {
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15";
  // What an iPad has reported since iPadOS 13: there is nothing in the string
  // that says iPad.
  const IPAD_AS_MAC =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15";
  const MAC = IPAD_AS_MAC;

  it("knows an iPhone from its user agent", () => {
    expect(isIosDevice(IPHONE, 5)).toBe(true);
    expect(isIosDevice("Mozilla/5.0 (iPad; CPU OS 16_0)", 5)).toBe(true);
  });

  it("knows an iPad that calls itself a Mac", () => {
    /*
    The case the user agent alone cannot answer. Without this an iPad in Safari
    is told its browser cannot receive notifications, when the truth is that it
    can as soon as the app is on the home screen — the opposite of useful.
    */
    expect(isIosDevice(IPAD_AS_MAC, 5)).toBe(true);
  });

  it("does not mistake a real Mac for one", () => {
    // A trackpad reports one touch point at most; a touch screen reports
    // several.
    expect(isIosDevice(MAC, 0)).toBe(false);
    expect(isIosDevice(MAC, 1)).toBe(false);
  });

  it("is false for everything else", () => {
    expect(isIosDevice("Mozilla/5.0 (Linux; Android 14) Chrome/120", 5)).toBe(
      false,
    );
    expect(isIosDevice("Mozilla/5.0 (Windows NT 10.0) Chrome/120", 10)).toBe(
      false,
    );
  });
});

describe("pushSupport, on an iPad that calls itself a Mac", () => {
  it("asks it to install rather than calling it unsupported", () => {
    // The two findings together: the platform is recognised, and recognising
    // it has to happen before the capability checks, because Safari reports
    // no push API at all until the app is installed.
    expect(
      pushSupport({
        ...CAPABLE,
        isIos: true,
        isStandalone: false,
        hasPushManager: false,
        hasNotifications: false,
      }),
    ).toBe("needsInstall");
  });
});
