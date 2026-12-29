"use client"; //Only for NextJS App Router

import { useRouter } from "@/i18n/routing";
import { Hanko } from "@teamhanko/hanko-elements";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

//@ts-expect-error, known environment variable type.
const hankoApi: string = process.env.NEXT_PUBLIC_HANKO_API_URL;

export default function LogoutMenuItem() {
  const router = useRouter();
  const t = useTranslations();

  const logout = async () => {
    try {
      await new Hanko(hankoApi).logout();
      const query = window.location.search.replace(/^\?/, "");
      router.push(query ? `/login?${query}` : "/login");
      router.refresh();
      return;
    } catch (error) {
      toast.error(t("LogoutError", { error: String(error) }), {
        duration: 2000,
      });
    }
  };

  return <DropdownMenuItem onClick={logout}>{t("SignOut")}</DropdownMenuItem>;
}
