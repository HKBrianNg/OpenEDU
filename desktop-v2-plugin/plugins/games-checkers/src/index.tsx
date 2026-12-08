import type { GamesApi, PluginModule } from '../../../shared/pluginTypes';
import { CheckerGame } from './CheckerGame';
import { createT } from './i18n';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: 'games-checkers',
  version: '0.1.0',
  activate(ctx) {
    const gamesApi = ctx.getApi<GamesApi>('games-core');
    if (!gamesApi) throw new Error('games-checkers requires the platform games API');

    const t = createT(ctx.t);
    const title = t('checkers.title');

    gamesApi.registerGame({
      id: 'checkers',
      title,
      route: '/games/checkers',
      icon: '🔵',
      description: t('checkers.desc'),
    });

    ctx.registerRoute({
      path: '/games/checkers',
      title,
      component: ({ ctx: routeCtx }) => <CheckerGame t={createT(routeCtx.t)} />,
    });

    cleanup = () => gamesApi.unregisterGame('checkers');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
