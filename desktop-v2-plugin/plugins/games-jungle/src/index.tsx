import manifest from '../manifest.json';
import type { GamesApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { JungleGame } from './JungleGame';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: manifest.id,
  version: manifest.version,
  activate(ctx) {
    const gamesApi = ctx.getApi<GamesApi>('games-core');
    if (!gamesApi) throw new Error('games-jungle requires the platform games API');

    const t = createT(ctx);
    const title = t('jungle.title');

    gamesApi.registerGame({
      id: 'jungle',
      title,
      route: '/games/jungle',
      icon: '🐯',
      description: t('jungle.desc'),
    });

    ctx.registerRoute({
      path: '/games/jungle',
      title,
      component: ({ ctx: routeCtx }) => <JungleGame t={createT(routeCtx)} />,
    });

    cleanup = () => gamesApi.unregisterGame('jungle');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
