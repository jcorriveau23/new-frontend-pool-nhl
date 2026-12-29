"use client";

import PageTitle from "@/components/page-title";
import PushNotificationsCard from "@/components/push-notifications-card";
import { useTranslations } from "next-intl";

import dynamic from "next/dynamic";
const HankoProfile = dynamic(() => import("@/components/hanko/hanko-profile"), {
  ssr: false,
});

export default function ProfilePage() {
  const t = useTranslations();

  return (
    <div className="mx-auto max-w-sm">
      <PageTitle title={t("ProfilePageTitle")} />
      <HankoProfile />
      {/*
      Notifications sit with the account rather than with a pool: one switch
      covers every pool you are in, and the subscription belongs to this
      browser on this device.
      */}
      <div className="mt-6">
        <PushNotificationsCard />
      </div>
    </div>
  );
}
