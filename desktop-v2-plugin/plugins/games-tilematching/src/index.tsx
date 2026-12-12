import manifest from '../manifest.json';
import type { GamesApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { TileMatchingGame } from './TileMatchingGame';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: manifest.id,
  version: manifest.version,
  activate(ctx) {
    const gamesApi = ctx.getApi<GamesApi>('games-core');
    if (!gamesApi) throw new Error('games-tilematching requires the platform games API');

    const t = createT(ctx);
    const title = t('tilematching.title');

    gamesApi.registerGame({
      id: 'tilematching',
      title,
      route: '/games/tilematching',
      icon: '🀄',
      description: t('tilematching.desc'),
    });

    ctx.registerRoute({
      path: '/games/tilematching',
      title,
      component: ({ ctx: routeCtx }) => <TileMatchingGame t={createT(routeCtx)} />,
    });

    cleanup = () => gamesApi.unregisterGame('tilematching');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
