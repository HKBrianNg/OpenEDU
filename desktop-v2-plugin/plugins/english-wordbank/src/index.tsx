import manifest from '../manifest.json';
import type { ContentApi, EnglishApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { WordBankPage } from './WordBankPage';

const ENTRY_ID = 'english-wordbank';
const ROUTE = '/english/englishword';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const englishApi = ctx.getApi<EnglishApi>('english-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!englishApi) throw new Error('english-wordbank requires the platform English API');
    if (!contentApi) throw new Error('english-wordbank requires the platform content API');

    const t = createT(ctx);
    const title = t('english.menu.wordbank.title');

    englishApi.registerEnglish({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '🔤',
      description: t('english.menu.wordbank.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <WordBankPage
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
