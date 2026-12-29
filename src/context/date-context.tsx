"use client";
/*
Module that share the context of the current date, the selected date 
and allow to update the selected date across the whole application.
*/
import { fetchDailyGames } from "@/lib/client-data";
import { useRouter, usePathname } from "@/i18n/routing";
import React, { createContext, useContext, ReactNode } from "react";
import { Score } from "../data/nhl/game";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

interface DateContextProps {
  currentDate: Date;
  selectedDate: Date | null;
  querySelectedDate: string;
  score: Score | null | undefined;
  updateDate: (newDate: Date | null) => void;
  updateDateWithString: (newDate: string) => void;
}

const DateContext = createContext<DateContextProps | undefined>(undefined);

export const useDateContext = (): DateContextProps => {
  const context = useContext(DateContext);
  if (!context) {
    throw new Error("useDateContext must be used within a DateProvider");
  }
  return context;
};

interface DateProviderProps {
  children: ReactNode;
}

/*
Mounted by `main-layout.tsx` on the routes that show NHL data, and left out of
the content-only ones — it reads `useSearchParams`, which is what would stop
those pages prerendering. `useDateContext` therefore throws on those four
routes by design: nothing there displays a date, and a throw says so at once
rather than quietly reading a date nobody set.
*/
export const DateProvider: React.FC<DateProviderProps> = ({ children }) => {
  const router = useRouter();
  const pathName = usePathname();
  const searchParams = useSearchParams();
  const querySelectedDate = searchParams.get("selectedDate") ?? "now";
  const currentParams = new URLSearchParams(searchParams.toString());
  const currentDate = new Date();

  const selectedDate = (() => {
    if (querySelectedDate === "now") {
      return null;
    }
    const parsedDate = new Date(querySelectedDate + "T00:00:00");
    return Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
  })();

  const query = useQuery({
    queryKey: ["daily_games", querySelectedDate],
    queryFn: () => fetchDailyGames(querySelectedDate),
    staleTime: 1000 * 60 * 3, // 3 minutes in ms
  });

  const updateDate = (newDate: Date | null) => {
    // Optionally update the URL to reflect the new selected date
    if (newDate === null) {
      currentParams.delete("selectedDate");
    } else {
      currentParams.set("selectedDate", newDate.toISOString().split("T")[0]);
    }

    router.push(`${pathName}?${currentParams.toString()}`);
  };

  const updateDateWithString = (newDate: string) => {
    // Optionally update the URL to reflect the new selected date
    currentParams.set("selectedDate", newDate);

    router.push(`${pathName}?${currentParams.toString()}`);
  };

  const contextValue: DateContextProps = {
    currentDate,
    selectedDate,
    querySelectedDate,
    score: query.data,
    updateDate,
    updateDateWithString,
  };

  return (
    <DateContext.Provider value={contextValue}>{children}</DateContext.Provider>
  );
};
