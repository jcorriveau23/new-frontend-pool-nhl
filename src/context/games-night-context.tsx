/*
Module that share the context of the selected date games context. 
Tells if there is a live game, also keeps the information of which teams plays against which team.
*/
"use client";
import { Game, GameState } from "@/data/nhl/game";
import React, { createContext, useContext, ReactNode } from "react";
import { useDateContext } from "./date-context";

export enum GamesNightStatus {
  // Tells the status of the games from the selected date.
  // The whole app will be able to parse the selected date.
  LIVE = 0,
  COMPLETED = 1,
  NOT_STARTED = 2,
  NO_GAMES = 3,
}

export interface GamesNightContextProps {
  gamesNightStatus: GamesNightStatus | null;
  playingAgainst: Record<number, number>;
  // The game each team plays on the selected date, keyed by team id. Carries
  // what `playingAgainst` leaves out: who is at home and when the puck drops.
  gameByTeam: Record<number, Game>;
}

const GamesNightContext = createContext<GamesNightContextProps | undefined>(
  undefined,
);

export const useGamesNightContext = (): GamesNightContextProps => {
  const context = useContext(GamesNightContext);
  if (!context) {
    throw new Error("useDateContext must be used within a DateProvider");
  }
  return context;
};

interface GamesNightProviderProps {
  children: ReactNode;
}

export const GamesNightProvider: React.FC<GamesNightProviderProps> = ({
  children,
}) => {
  const { score } = useDateContext();
  const { gamesNightStatus, playingAgainst, gameByTeam } = React.useMemo(() => {
    if (score === undefined) {
      return {
        gamesNightStatus: null,
        playingAgainst: {},
        gameByTeam: {},
      };
    }

    const games = score?.games ?? [];
    let status: GamesNightStatus;
    if (games.length === 0) {
      status = GamesNightStatus.NO_GAMES;
    } else if (
      games.every(
        (game) =>
          game.gameState === GameState.OFF || game.gameState === GameState.PPD,
      )
    ) {
      status = GamesNightStatus.COMPLETED;
    } else if (
      games.every(
        (game) =>
          game.gameState === GameState.FUT ||
          game.gameState === GameState.PRE ||
          game.gameState === GameState.PPD,
      )
    ) {
      status = GamesNightStatus.NOT_STARTED;
    } else {
      status = GamesNightStatus.LIVE;
    }

    const playingAgainst: Record<number, number> = {};
    const gameByTeam: Record<number, Game> = {};
    for (const game of games) {
      playingAgainst[game.awayTeam.id] = game.homeTeam.id;
      playingAgainst[game.homeTeam.id] = game.awayTeam.id;
      gameByTeam[game.awayTeam.id] = game;
      gameByTeam[game.homeTeam.id] = game;
    }

    return { gamesNightStatus: status, playingAgainst, gameByTeam };
  }, [score]);

  const contextValue: GamesNightContextProps = {
    gamesNightStatus,
    playingAgainst,
    gameByTeam,
  };

  return (
    <GamesNightContext.Provider value={contextValue}>
      {children}
    </GamesNightContext.Provider>
  );
};
