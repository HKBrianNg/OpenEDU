import manifest from '../manifest.json';
import type { GamesApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { TicTacToe } from './TicTacToe';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: manifest.id,
  version: manifest.version,
  activate(ctx) {
    const gamesApi = ctx.getApi<GamesApi>('games-core');
    if (!gamesApi) throw new Error('games-tictactoe requires the platform games API');

    const t = createT(ctx);
    const title = t('tictactoe.title');

    gamesApi.registerGame({
      id: 'tictactoe',
      title,
      route: '/games/tictactoe',
      icon: '❌',
      description: t('tictactoe.desc'),
    });

    ctx.registerRoute({
      path: '/games/tictactoe',
      title,
      component: ({ ctx: routeCtx }) => <TicTacToe t={createT(routeCtx)} />,
    });

    cleanup = () => gamesApi.unregisterGame('tictactoe');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
