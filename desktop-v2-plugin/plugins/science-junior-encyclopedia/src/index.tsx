import manifest from '../manifest.json';
import type { ContentApi, PluginModule, ScienceApi } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { JuniorEncyclopedia } from './JuniorEncyclopedia';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: 'science-junior-encyclopedia',
  version: manifest.version,
  activate(ctx) {
    const scienceApi = ctx.getApi<ScienceApi>('science-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!scienceApi) throw new Error('science-junior-encyclopedia requires the platform science API');
    if (!contentApi) throw new Error('science-junior-encyclopedia requires the platform content API');

    const t = createT(ctx);
    const title = t('science.menu.encyclopedia.title');

    scienceApi.registerScience({
      id: 'science-junior-encyclopedia',
      title,
      route: '/science/encyclopedia',
      icon: '🌍',
      description: t('science.menu.encyclopedia.desc'),
    });

    ctx.registerRoute({
      path: '/science/encyclopedia',
      title,
      component: ({ ctx: routeCtx }) => (
        <JuniorEncyclopedia contentApi={contentApi} t={createT(routeCtx)} />
      ),
    });

    cleanup = () => scienceApi.unregisterScience('science-junior-encyclopedia');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
