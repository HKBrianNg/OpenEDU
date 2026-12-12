import manifest from '../manifest.json';
import type { ContentApi, EnglishApi, PluginModule } from '../../../shared/pluginTypes';
import { Basic300Page } from './Basic300Page';
import { createT } from './i18n';

const ENTRY_ID = 'english-basic300';
const ROUTE = '/english/basic300';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const englishApi = ctx.getApi<EnglishApi>('english-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!englishApi) throw new Error('english-basic300 requires the platform English API');
    if (!contentApi) throw new Error('english-basic300 requires the platform content API');

    const t = createT(ctx);
    const title = t('english.menu.300.title');

    englishApi.registerEnglish({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '📖',
      description: t('english.menu.300.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <Basic300Page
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
