import manifest from '../manifest.json';
import type { ContentApi, PluginModule, ScienceApi } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { KnowledgeBase } from './KnowledgeBase';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: 'science-knowledge',
  version: manifest.version,
  activate(ctx) {
    const scienceApi = ctx.getApi<ScienceApi>('science-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!scienceApi) throw new Error('science-knowledge requires the platform science API');
    if (!contentApi) throw new Error('science-knowledge requires the platform content API');

    const t = createT(ctx);
    const title = t('science.menu.knowledge.title');

    scienceApi.registerScience({
      id: 'science-knowledge-base',
      title,
      route: '/science/knowledge',
      icon: '📚',
      description: t('science.menu.knowledge.desc'),
    });

    ctx.registerRoute({
      path: '/science/knowledge',
      title,
      component: ({ ctx: routeCtx }) => (
        <KnowledgeBase contentApi={contentApi} t={createT(routeCtx)} />
      ),
    });

    cleanup = () => scienceApi.unregisterScience('science-knowledge-base');
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
