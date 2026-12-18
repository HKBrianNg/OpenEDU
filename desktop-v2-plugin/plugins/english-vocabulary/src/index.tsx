import manifest from '../manifest.json';
import type { ContentApi, EnglishApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { VocabularyPage } from './VocabularyPage';

const ENTRY_ID = 'english-vocabulary';
const ROUTE = '/english/vocabulary';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const englishApi = ctx.getApi<EnglishApi>('english-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!englishApi) throw new Error('english-vocabulary requires the platform English API');
    if (!contentApi) throw new Error('english-vocabulary requires the platform content API');

    const t = createT(ctx);
    const title = t('vocab.menu.title');

    englishApi.registerEnglish({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '🔤',
      description: t('vocab.menu.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <VocabularyPage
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
