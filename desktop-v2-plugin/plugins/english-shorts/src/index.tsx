import manifest from '../manifest.json';
import type { ContentApi, EnglishApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { ShortsPage } from './ShortsPage';

const ENTRY_ID = 'english-shorts';
const ROUTE = '/english/englishshorts';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const englishApi = ctx.getApi<EnglishApi>('english-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!englishApi) throw new Error('english-shorts requires the platform English API');
    if (!contentApi) throw new Error('english-shorts requires the platform content API');

    const t = createT(ctx);
    const title = t('english.menu.short.title');

    englishApi.registerEnglish({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '💬',
      description: t('english.menu.short.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <ShortsPage
          contentApi={contentApi}
          t={createT(routeCtx)}
          locale={routeCtx.locale}
        />
      ),
    });

    cleanup = () => englishApi.unregisterEnglish(ENTRY_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
