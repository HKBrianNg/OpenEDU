import type { GameEntry, GamesApi } from '../../desktop-v2-plugin/shared/pluginTypes';

const games: GameEntry[] = [];

function registerGame(game: GameEntry): void {
  const index = games.findIndex((item) => item.id === game.id);
  if (index >= 0) games[index] = game;
  else games.push(game);
}

function unregisterGame(id: string): void {
  const index = games.findIndex((item) => item.id === id);
  if (index >= 0) games.splice(index, 1);
}

function getGames(): GameEntry[] {
  return [...games];
}

export const gamesApi: GamesApi = { registerGame, unregisterGame, getGames };
