/*
What the notifications card says in each of the states it can be in.

Most of this component is explanation rather than behaviour, and the
explanations are the point: a disabled switch with nothing beside it is what
makes somebody think the feature is broken when it is merely unavailable. So
each unavailable state is asserted to say its own thing, and the one case that
is not about the browser at all — a server with no signing key — is asserted
not to offer a switch.
*/

import * as React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toast } from "sonner";

import PushNotificationsCard from "./push-notifications-card";

const fetchPushConfig = vi.fn();
const savePushSubscription = vi.fn();
const sendTestPush = vi.fn();
const fetchPushPreferences = vi.fn();
const savePushPreferences = vi.fn();

vi.mock("@/lib/push-api", () => ({
  fetchPushConfig: () => fetchPushConfig(),
  savePushSubscription: (...args: unknown[]) => savePushSubscription(...args),
  deletePushSubscription: vi.fn(),
  sendTestPush: () => sendTestPush(),
  fetchPushPreferences: () => fetchPushPreferences(),
  savePushPreferences: (...args: unknown[]) => savePushPreferences(...args),
}));

vi.mock("@/context/useSessionData", () => ({
  useSession: () => ({ info: { jwt: "a-jwt" }, isResolved: true }),
}));

vi.mock("@/context/useUserData", () => ({
  useUser: () => ({ info: { id: "me" }, isResolved: true }),
}));

// Declared inside the factory, not captured from above: `vi.mock` is hoisted
// to the top of the file, so a reference to a `const` here is read before it
// exists.
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// What the browser looks like. Swapped per test through the real `pushSupport`
// rules, so the states asserted here are the ones that module can produce.
let userAgent = "Mozilla/5.0 (Linux; Android 14) Chrome/120";
let standalone = false;
let permission: NotificationPermission = "default";
let hasPushManager = true;
// A subscription the browser already holds from a previous visit.
let existingSubscription: unknown = null;

const browserSubscription = (endpoint: string) => ({
  endpoint,
  getKey: (name: string) => new Uint8Array(name === "auth" ? 16 : 65).buffer,
  unsubscribe: vi.fn().mockResolvedValue(true),
});

vi.mock("@/lib/push", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/push")>();
  return {
    ...real,
    // The one function that reads the browser; everything downstream of it is
    // the real implementation.
    readPushEnvironment: (isInAppBrowser: boolean) => ({
      hasServiceWorker: true,
      hasPushManager,
      hasNotifications: true,
      permission,
      isIos: /iphone|ipad/i.test(userAgent),
      isStandalone: standalone,
      isInAppBrowser,
    }),
    registerWorker: vi.fn().mockResolvedValue({
      pushManager: {
        subscribe: vi.fn().mockResolvedValue({
          endpoint: "https://push.example.com/abc",
          getKey: (name: string) =>
            new Uint8Array(name === "auth" ? 16 : 65).buffer,
          unsubscribe: vi.fn().mockResolvedValue(true),
        }),
      },
    }),
  };
});

beforeEach(() => {
  userAgent = "Mozilla/5.0 (Linux; Android 14) Chrome/120";
  standalone = false;
  permission = "default";
  hasPushManager = true;

  fetchPushConfig.mockReset().mockResolvedValue({
    ok: true,
    data: { public_key: "BCST95SrjLRsH8NdzfWFhC" },
  });
  savePushSubscription.mockReset().mockResolvedValue({ ok: true, data: {} });
  sendTestPush.mockReset();
  fetchPushPreferences.mockReset().mockResolvedValue({
    ok: true,
    data: { survivor_pick: true, roster_day: true },
  });
  savePushPreferences
    .mockReset()
    .mockImplementation((preferences: unknown) =>
      Promise.resolve({ ok: true, data: preferences }),
    );
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.success).mockReset();

  Object.defineProperty(window.navigator, "userAgent", {
    get: () => userAgent,
    configurable: true,
  });
  existingSubscription = null;
  // No existing subscription unless a test sets one.
  Object.defineProperty(window.navigator, "serviceWorker", {
    value: {
      getRegistration: vi.fn().mockImplementation(() =>
        Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(existingSubscription),
          },
        }),
      ),
      ready: Promise.resolve({}),
    },
    configurable: true,
  });
  Object.defineProperty(window, "Notification", {
    value: { requestPermission: vi.fn().mockResolvedValue("granted") },
    configurable: true,
  });
});

describe("PushNotificationsCard", () => {
  it("offers to turn notifications on where they can be", async () => {
    render(<PushNotificationsCard />);

    expect(
      await screen.findByRole("button", { name: /PushTurnOn/ }),
    ).toBeInTheDocument();
  });

  it("asks an iPhone to install the app first", async () => {
    // Not "unsupported": it starts working the moment the app is on the home
    // screen, and the sentence says how.
    userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari";
    hasPushManager = false;

    render(<PushNotificationsCard />);

    expect(await screen.findByText("PushNeedsInstall")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /PushTurnOn/ }),
    ).not.toBeInTheDocument();
  });

  it("points a blocked browser at its own settings", async () => {
    // The prompt is spent, so a button here could do nothing at all.
    permission = "denied";

    render(<PushNotificationsCard />);

    expect(await screen.findByText("PushDenied")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /PushTurnOn/ }),
    ).not.toBeInTheDocument();
  });

  it("says so when the server has no signing key, and offers nothing", async () => {
    // The one explanation on this screen that is not about the browser.
    fetchPushConfig.mockResolvedValue({ ok: true, data: { public_key: null } });

    render(<PushNotificationsCard />);

    expect(await screen.findByText("PushNotConfigured")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /PushTurnOn/ }),
    ).not.toBeInTheDocument();
  });

  it("subscribes and files the subscription with the server", async () => {
    render(<PushNotificationsCard />);
    await userEvent.click(
      await screen.findByRole("button", { name: /PushTurnOn/ }),
    );

    await waitFor(() => expect(savePushSubscription).toHaveBeenCalled());
    const [keys, locale] = savePushSubscription.mock.calls[0];
    expect(keys.endpoint).toBe("https://push.example.com/abc");
    // The keys reach the server as base64url strings, not as buffers.
    expect(typeof keys.p256dh).toBe("string");
    // And the language is captured now, because a job composing a
    // notification hours later cannot ask the browser.
    expect(locale).toBe("en");

    // Once on, the test send appears — the only way to learn whether a
    // notification actually reaches the device.
    expect(
      await screen.findByRole("button", { name: /PushSendTest/ }),
    ).toBeInTheDocument();
  });

  it("rolls the browser back when the server will not store it", async () => {
    /*
    Otherwise the browser holds a subscription the server has no record of: the
    switch reads as on, and nothing can ever be sent to it.
    */
    savePushSubscription.mockResolvedValue({ ok: false, error: "nope" });

    render(<PushNotificationsCard />);
    await userEvent.click(
      await screen.findByRole("button", { name: /PushTurnOn/ }),
    );

    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: /PushSendTest/ }),
    ).not.toBeInTheDocument();
  });

  it("says plainly when a test had no device to go to", async () => {
    // Different from "sent and did not appear", and the fix is different too.
    sendTestPush.mockResolvedValue({
      ok: true,
      data: { sent: 0, expired: 1, failed: 0 },
    });

    render(<PushNotificationsCard />);
    await userEvent.click(
      await screen.findByRole("button", { name: /PushTurnOn/ }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: /PushSendTest/ }),
    );

    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith("PushTestNoDevices"),
    );
  });
});

describe("PushNotificationsCard, reconciling with the server", () => {
  const EXISTING = "https://fcm.googleapis.com/fcm/send/already-here";

  it("files a subscription the browser already had", async () => {
    /*
    The gap this closes. The browser remembers a subscription across visits and
    across accounts, and the server's copy is the half that can be missing or
    wrong — a shared machine where it was filed under whoever was signed in
    last, or a row the server no longer has. Both left the switch reading "on"
    while nothing arrived.
    */
    existingSubscription = browserSubscription(EXISTING);

    render(<PushNotificationsCard />);

    await waitFor(() => expect(savePushSubscription).toHaveBeenCalled());
    expect(savePushSubscription.mock.calls[0][0].endpoint).toBe(EXISTING);
    // And it still reads as on, which it always did — that part was never the
    // problem.
    expect(
      await screen.findByRole("button", { name: /PushTurnOff/ }),
    ).toBeInTheDocument();
  });

  it("files it once, not on every render", async () => {
    existingSubscription = browserSubscription(EXISTING);

    const { rerender } = render(<PushNotificationsCard />);
    await waitFor(() => expect(savePushSubscription).toHaveBeenCalledTimes(1));

    rerender(<PushNotificationsCard />);
    await act(async () => {});

    expect(savePushSubscription).toHaveBeenCalledTimes(1);
  });

  it("files nothing when the browser has no subscription", async () => {
    render(<PushNotificationsCard />);
    await screen.findByRole("button", { name: /PushTurnOn/ });
    await act(async () => {});

    expect(savePushSubscription).not.toHaveBeenCalled();
  });

  it("does not file the same subscription twice after enabling", async () => {
    // `enable` saves, and the reconciling effect then sees the subscription it
    // just created; without the guard that is a second write of the same row.
    render(<PushNotificationsCard />);
    await userEvent.click(
      await screen.findByRole("button", { name: /PushTurnOn/ }),
    );

    await waitFor(() => expect(savePushSubscription).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(savePushSubscription).toHaveBeenCalledTimes(1);
  });

  it("tells the user when turning them on throws", async () => {
    /*
    `requestPermission`, `register` and `subscribe` can all reject rather than
    answer. Without a catch the press did nothing visible and the rejection
    went unhandled.
    */
    vi.mocked(window.Notification.requestPermission).mockRejectedValue(
      new Error("blocked by policy"),
    );

    render(<PushNotificationsCard />);
    await userEvent.click(
      await screen.findByRole("button", { name: /PushTurnOn/ }),
    );

    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
        'PushCouldNotEnable:{"error":"blocked by policy"}',
      ),
    );
  });
});

describe("PushNotificationsCard, choosing which reminders", () => {
  const EXISTING = "https://fcm.googleapis.com/fcm/send/already-here";

  it("shows nothing to choose while notifications are off", async () => {
    // A switch for something that cannot arrive would be a promise the page
    // cannot keep.
    render(<PushNotificationsCard />);
    await screen.findByRole("button", { name: /PushTurnOn/ });
    await act(async () => {});

    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(fetchPushPreferences).not.toHaveBeenCalled();
  });

  it("shows a switch per kind, as the account saved them", async () => {
    existingSubscription = browserSubscription(EXISTING);
    fetchPushPreferences.mockResolvedValue({
      ok: true,
      data: { survivor_pick: true, roster_day: false },
    });

    render(<PushNotificationsCard />);

    const survivor = await screen.findByRole("switch", {
      name: "PushSurvivorPick",
    });
    const roster = screen.getByRole("switch", { name: "PushRosterDay" });
    expect(survivor).toHaveAttribute("aria-checked", "true");
    expect(roster).toHaveAttribute("aria-checked", "false");
  });

  it("saves a switch the moment it moves", async () => {
    existingSubscription = browserSubscription(EXISTING);

    render(<PushNotificationsCard />);
    await userEvent.click(
      await screen.findByRole("switch", { name: "PushRosterDay" }),
    );

    await waitFor(() =>
      expect(savePushPreferences).toHaveBeenCalledWith(
        { survivor_pick: true, roster_day: false },
        "a-jwt",
      ),
    );
    expect(
      screen.getByRole("switch", { name: "PushRosterDay" }),
    ).toHaveAttribute("aria-checked", "false");
  });

  it("puts a switch back when the server refuses", async () => {
    // Left moved, it would claim a choice that was never saved.
    existingSubscription = browserSubscription(EXISTING);
    savePushPreferences.mockResolvedValue({ ok: false, error: "nope" });

    render(<PushNotificationsCard />);
    await userEvent.click(
      await screen.findByRole("switch", { name: "PushSurvivorPick" }),
    );

    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
        'PushCouldNotSavePreferences:{"error":"nope"}',
      ),
    );
    expect(
      screen.getByRole("switch", { name: "PushSurvivorPick" }),
    ).toHaveAttribute("aria-checked", "true");
  });

  it("hides the switches when the choices could not be read", async () => {
    // Showing defaults instead could show "on" for something the account
    // turned off, and a press would then save the wrong thing.
    existingSubscription = browserSubscription(EXISTING);
    fetchPushPreferences.mockResolvedValue({ ok: false, error: "down" });

    render(<PushNotificationsCard />);
    await screen.findByRole("button", { name: /PushTurnOff/ });
    await act(async () => {});

    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});
