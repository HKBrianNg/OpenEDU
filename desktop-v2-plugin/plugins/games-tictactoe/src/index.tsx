import type { GamesApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { TicTacToe } from './TicTacToe';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: 'games-tictactoe',
  version: '0.1.0',
  activate(ctx) {
    const gamesApi = ctx.getApi<GamesApi>('games-core');
    if (!gamesApi) throw new Error('games-tictactoe requires the platform games API');

    const t = createT(ctx.t);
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
      component: ({ ctx: routeCtx }) => <TicTacToe t={createT(routeCtx.t)} />,
    });

    cleanup = () => gamesApi.unregisterGame('tictactoe');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
