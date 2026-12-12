import manifest from '../manifest.json';
import type { GamesApi, PluginModule } from '../../../shared/pluginTypes';
import { CheckerGame } from './CheckerGame';
import { createT } from './i18n';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: manifest.id,
  version: manifest.version,
  activate(ctx) {
    const gamesApi = ctx.getApi<GamesApi>('games-core');
    if (!gamesApi) throw new Error('games-checkers requires the platform games API');

    const t = createT(ctx);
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
      component: ({ ctx: routeCtx }) => <CheckerGame t={createT(routeCtx)} />,
    });

    cleanup = () => gamesApi.unregisterGame('checkers');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
