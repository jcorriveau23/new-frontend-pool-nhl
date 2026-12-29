/*
Browser calls to the push endpoints.

Only one is public: the signing key, which the browser needs before there is
anybody signed in to authenticate. The rest act on a device or an account and
take the bearer token, because a subscription belongs to an account — the
backend reads whose it is from the token and never from the body.
*/

import { ApiResult, apiAuthedGet, apiGet, apiPost } from "@/lib/client-api";
import { PushKeys } from "@/lib/push";

/*
What the server will sign with, or nothing.

`public_key` absent means this deployment has configured no key, which the
screen reads as "notifications are not set up here" — the one case where it
should say nothing at all rather than offering a toggle.
*/
export interface PushConfig {
  public_key: string | null;
}

/*
What one send came to.

`sent` is "the push service accepted it", which is not "it arrived": delivery
to a locked phone is between the push service and the device, and nothing here
can learn the difference. `expired` is housekeeping — browsers drop
subscriptions routinely and the backend deletes them as it finds them.
*/
export interface PushDelivery {
  sent: number;
  expired: number;
  failed: number;
}

export function fetchPushConfig(): Promise<ApiResult<PushConfig>> {
  return apiGet<PushConfig>("/push/config");
}

export function savePushSubscription(
  keys: PushKeys,
  // The language to compose notifications in. Captured now because a
  // notification written hours later by a job cannot ask the browser.
  locale: string,
  jwt: string | null | undefined,
): Promise<ApiResult<PushConfig>> {
  return apiPost<PushConfig>("/push/subscribe", { ...keys, locale }, jwt);
}

export function deletePushSubscription(
  endpoint: string,
  jwt: string | null | undefined,
): Promise<ApiResult<null>> {
  return apiPost<null>("/push/unsubscribe", { endpoint }, jwt);
}

/*
Send yourself one.

The only way to find out whether a notification this server signs actually
arrives on the phone in your hand — which no unit test can answer, since every
step that could fail is between the push service, the operating system and the
device.
*/
export function sendTestPush(
  jwt: string | null | undefined,
): Promise<ApiResult<PushDelivery>> {
  return apiPost<PushDelivery>("/push/test", {}, jwt);
}

/*
Which reminders an account wants.

Per account rather than per device: turning roster-day reminders off on the
phone should not leave the laptop still sending them. Everything is on until
somebody says otherwise.
*/
export interface PushPreferences {
  survivor_pick: boolean;
  roster_day: boolean;
}

export function fetchPushPreferences(
  jwt: string | null | undefined,
): Promise<ApiResult<PushPreferences>> {
  return apiAuthedGet<PushPreferences>("/push/preferences", jwt);
}

export function savePushPreferences(
  preferences: PushPreferences,
  jwt: string | null | undefined,
): Promise<ApiResult<PushPreferences>> {
  return apiPost<PushPreferences>("/push/preferences", preferences, jwt);
}
