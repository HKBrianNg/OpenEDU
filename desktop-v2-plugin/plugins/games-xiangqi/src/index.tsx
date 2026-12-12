import manifest from '../manifest.json';
import type { GamesApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { XiangqiGame } from './XiangqiGame';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: manifest.id,
  version: manifest.version,
  activate(ctx) {
    const gamesApi = ctx.getApi<GamesApi>('games-core');
    if (!gamesApi) throw new Error('games-xiangqi requires the platform games API');

    const t = createT(ctx);
    const title = t('xiangqi.title');

    gamesApi.registerGame({
      id: 'xiangqi',
      title,
      route: '/games/xiangqi',
      icon: '♞',
      description: t('xiangqi.desc'),
    });

    ctx.registerRoute({
      path: '/games/xiangqi',
      title,
      component: ({ ctx: routeCtx }) => <XiangqiGame t={createT(routeCtx)} />,
    });

    cleanup = () => gamesApi.unregisterGame('xiangqi');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
