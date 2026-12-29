"use client";

/*
Turning notifications on, and proving they work.

It lives on the profile page because a subscription belongs to an account and a
device, not to a pool: one switch here covers every pool you are in. Below it,
once notifications are on, one switch per kind of reminder — a survivor pick
still to make, a roster pool's change day — because somebody in five pools
should be able to keep the one that costs a strike and silence the other.

The screen's job is mostly to tell the truth about what this browser can do.
Four of the five states it can be in are "not yet, and here is why" — an
iPhone that has not been installed, a social webview, a permission already
refused, a browser too old — and each of those wants a different sentence. A
single disabled toggle with no explanation is what makes people think the
feature is broken rather than unavailable.

What it deliberately does not do is ask on arrival. The permission prompt is
spent the first time: refused, no page can ever reopen it. So it is behind a
button somebody presses.
*/

import * as React from "react";
import { Bell, BellOff, Send, Smartphone, TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useSession } from "@/context/useSessionData";
import { useUser } from "@/context/useUserData";
import { detectInAppBrowser } from "@/lib/in-app-browser";
import {
  PushSupport,
  base64UrlToBytes,
  pushSupport,
  readPushEnvironment,
  registerWorker,
  subscriptionKeys,
} from "@/lib/push";
import {
  PushPreferences,
  deletePushSubscription,
  fetchPushConfig,
  fetchPushPreferences,
  savePushPreferences,
  savePushSubscription,
  sendTestPush,
} from "@/lib/push-api";

// What each state that is not `ready` has to say for itself.
const UNAVAILABLE_MESSAGE: Record<Exclude<PushSupport, "ready">, string> = {
  needsInstall: "PushNeedsInstall",
  inAppBrowser: "PushInAppBrowser",
  denied: "PushDenied",
  unsupported: "PushUnsupported",
};

// The kinds of reminder, in the order they are shown, with their wording.
const REMINDER_KINDS: {
  key: keyof PushPreferences;
  label: string;
  description: string;
}[] = [
  {
    key: "survivor_pick",
    label: "PushSurvivorPick",
    description: "PushSurvivorPickDescription",
  },
  {
    key: "roster_day",
    label: "PushRosterDay",
    description: "PushRosterDayDescription",
  },
];

export default function PushNotificationsCard() {
  const t = useTranslations();
  const locale = useLocale();
  const userSession = useSession();
  const userData = useUser();
  const jwt = userSession.info?.jwt;

  const [support, setSupport] = React.useState<PushSupport | null>(null);
  // The server's signing key, and whether it has one at all.
  const [publicKey, setPublicKey] = React.useState<string | null | undefined>(
    undefined,
  );
  const [subscription, setSubscription] =
    React.useState<PushSubscription | null>(null);
  const [isWorking, setIsWorking] = React.useState(false);
  // The account's reminder choices; `null` until they have been read.
  const [preferences, setPreferences] = React.useState<PushPreferences | null>(
    null,
  );

  /*
  What this browser can do, and whether it is already subscribed.

  Read once on mount. The existing subscription matters: a browser remembers it
  across visits, so somebody who turned notifications on last week should find
  the switch already on rather than being asked again.
  */
  React.useEffect(() => {
    const environment = readPushEnvironment(
      detectInAppBrowser(window.navigator.userAgent) !== null,
    );
    if (environment === null) {
      return;
    }

    const answer = pushSupport(environment);
    setSupport(answer);

    if (answer !== "ready") {
      return;
    }

    void (async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      setSubscription(
        (await registration?.pushManager.getSubscription()) ?? null,
      );
    })();
  }, []);

  /*
  File a subscription the browser already had.

  The browser remembers one across visits and across accounts; the server's
  copy is the half that can be missing or wrong, and nothing here used to
  reconcile them. Two cases, both of which left the switch reading "on" while
  nothing arrived:

    - a shared machine, where the subscription was filed under whoever was
      signed in last. The backend moves the row to the account using the
      device, but only when the device says so — which is this;
    - a row the server no longer has, because it expired or the database was
      replaced.

  An upsert, so re-filing costs one write and nothing is duplicated. Kept to
  once per endpoint per session with a ref, since neither the browser's
  subscription nor the signed-in account changes often enough to be worth
  writing on every render.

  Silently: this reconciles state nobody asked about, and a toast on a page
  somebody opened to read their pool would be the loudest thing on it.
  */
  const filed = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (
      subscription === null ||
      !jwt ||
      filed.current === subscription.endpoint
    ) {
      return;
    }

    const keys = subscriptionKeys(subscription);
    if (keys === null) {
      return;
    }

    filed.current = subscription.endpoint;
    void savePushSubscription(keys, locale, jwt);
  }, [subscription, jwt, locale]);

  /*
  The account's reminder choices, read once notifications are on here — the
  only time the switches are shown. Per account, so they are the same on every
  device; a failed read leaves them hidden rather than showing defaults that
  might not be what was saved.
  */
  const isSubscribed = subscription !== null;

  React.useEffect(() => {
    if (!isSubscribed || !jwt) {
      return;
    }

    void (async () => {
      const res = await fetchPushPreferences(jwt);
      if (res.ok) {
        setPreferences(res.data);
      }
    })();
  }, [isSubscribed, jwt]);

  /*
  Saved the moment a switch moves, showing the new position straight away and
  putting it back if the server refuses — a switch that waits on a round trip
  feels broken, and one that stays moved after a refusal is lying.
  */
  const toggle = async (key: keyof PushPreferences, value: boolean) => {
    if (preferences === null) {
      return;
    }

    const previous = preferences;
    const next = { ...preferences, [key]: value };
    setPreferences(next);

    const res = await savePushPreferences(next, jwt);
    if (!res.ok) {
      setPreferences(previous);
      toast.error(t("PushCouldNotSavePreferences", { error: res.error }));
    }
  };

  // The key is asked for whatever this browser supports: a deployment with no
  // key should say so rather than offering a switch that cannot work.
  React.useEffect(() => {
    void (async () => {
      const res = await fetchPushConfig();
      setPublicKey(res.ok ? res.data.public_key : null);
    })();
  }, []);

  const enable = async () => {
    if (!publicKey) {
      return;
    }
    setIsWorking(true);

    try {
      // Every step below can throw rather than answer: `requestPermission` on
      // a browser that has disabled it by policy, `register` on a worker that
      // will not parse, `subscribe` on a key the browser rejects. Caught, or
      // the press does nothing at all and the rejection goes unhandled.
      /*
      Permission first, and from inside the click.

      Browsers only honour the request from a user gesture, and asking before
      the worker is registered means somebody who allows it is not left waiting
      on a registration that might fail afterwards.
      */
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setSupport(permission === "denied" ? "denied" : "ready");
        return;
      }

      const registration = await registerWorker();
      const granted = await registration.pushManager.subscribe({
        // Required, and true is the only accepted value in practice: a silent
        // push is not something a site may do.
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(publicKey),
      });

      const keys = subscriptionKeys(granted);
      if (keys === null) {
        // A subscription with no keys cannot be encrypted to, so filing it
        // would store a device that could never be reached.
        toast.error(t("PushCouldNotEnable", { error: t("PushNoKeys") }));
        await granted.unsubscribe();
        return;
      }

      const saved = await savePushSubscription(keys, locale, jwt);
      if (!saved.ok) {
        // Rolled back, so the browser is not left holding a subscription the
        // server has no record of — the toggle would read as on while nothing
        // could ever be sent to it.
        await granted.unsubscribe();
        toast.error(t("PushCouldNotEnable", { error: saved.error }));
        return;
      }

      // Noted as filed, so the reconciling effect above does not write the
      // same subscription a second time.
      filed.current = granted.endpoint;
      setSubscription(granted);
      toast.success(t("PushEnabled"));
    } catch (error) {
      toast.error(
        t("PushCouldNotEnable", {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setIsWorking(false);
    }
  };

  const disable = async () => {
    if (subscription === null) {
      return;
    }
    setIsWorking(true);

    try {
      // The server first: a browser that unsubscribed while the server kept
      // the row would be sent notifications it can no longer receive, and the
      // row would only be cleaned up when the push service reported it gone.
      const removed = await deletePushSubscription(subscription.endpoint, jwt);
      if (!removed.ok) {
        toast.error(t("PushCouldNotDisable", { error: removed.error }));
        return;
      }

      await subscription.unsubscribe();
      filed.current = null;
      setSubscription(null);
      toast.success(t("PushDisabled"));
    } catch (error) {
      toast.error(
        t("PushCouldNotDisable", {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setIsWorking(false);
    }
  };

  const test = async () => {
    setIsWorking(true);
    const res = await sendTestPush(jwt);
    setIsWorking(false);

    if (!res.ok) {
      toast.error(t("PushCouldNotTest", { error: res.error }));
      return;
    }

    /*
    "Accepted by the push service" is the most this can honestly claim.

    Whether it reaches a locked phone is between that service and the device,
    so a count of zero is worth saying plainly — it means the server had no
    device on file for this account, which is a different problem from a
    notification that was sent and did not appear.
    */
    if (res.data.sent === 0) {
      toast.error(t("PushTestNoDevices"));
      return;
    }
    toast.success(t("PushTestSent", { count: res.data.sent }));
  };

  // Nothing to offer somebody who is not signed in: a subscription belongs to
  // an account.
  if (!userData.info?.id) {
    return null;
  }

  if (support === null || publicKey === undefined) {
    return <Skeleton className="h-40 w-full" />;
  }

  // The deployment itself has no key. Said plainly, because every other
  // explanation on this screen is about the browser and this one is not.
  if (publicKey === null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BellOff className="size-4" />
            {t("PushTitle")}
          </CardTitle>
          <CardDescription>{t("PushNotConfigured")}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const isOn = subscription !== null;

  return (
    <Card className="text-left">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {isOn ? <Bell className="size-4" /> : <BellOff className="size-4" />}
          {t("PushTitle")}
        </CardTitle>
        <CardDescription>{t("PushDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {support === "ready" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={isOn ? "outline" : "default"}
              disabled={isWorking}
              onClick={() => void (isOn ? disable() : enable())}
            >
              {isOn ? (
                <BellOff className="size-4" />
              ) : (
                <Bell className="size-4" />
              )}
              {t(isOn ? "PushTurnOff" : "PushTurnOn")}
            </Button>

            {/*
            Only once it is on, and it is not decoration: every step that can
            go wrong after this point is in the push service, the operating
            system and the device, so the only way to know notifications work
            is to receive one.
            */}
            {isOn ? (
              <Button
                variant="ghost"
                disabled={isWorking}
                onClick={() => void test()}
              >
                <Send className="size-4" />
                {t("PushSendTest")}
              </Button>
            ) : null}
          </div>
        ) : (
          <Alert>
            {support === "needsInstall" ? (
              <Smartphone className="size-4" />
            ) : (
              <TriangleAlert className="size-4" />
            )}
            <AlertDescription>
              {t(UNAVAILABLE_MESSAGE[support])}
            </AlertDescription>
          </Alert>
        )}

        {isOn && preferences !== null ? (
          <div className="space-y-3 border-t pt-3">
            {REMINDER_KINDS.map(({ key, label, description }) => (
              <div
                key={key}
                className="flex flex-row items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <Label htmlFor={`push-${key}`}>{t(label)}</Label>
                  <p className="text-muted-foreground text-xs">
                    {t(description)}
                  </p>
                </div>
                <Switch
                  id={`push-${key}`}
                  checked={preferences[key]}
                  onCheckedChange={(value) => void toggle(key, value)}
                />
              </div>
            ))}
          </div>
        ) : null}

        {/* The thing people are surprised by, said once where it matters. */}
        {isOn ? (
          <p className="text-muted-foreground text-xs">{t("PushPerDevice")}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
