import manifest from '../manifest.json';
import type { BooksApi, ContentApi, PluginModule } from '../../../shared/pluginTypes';
import { JuniorEncyclopediaPage } from './JuniorEncyclopediaPage';
import { createT } from './i18n';

const ENTRY_ID = 'books-junior-encyclopedia';
const ROUTE = '/books/junior-encyclopedia';
const ICON = '📚';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const booksApi = ctx.getApi<BooksApi>('books-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!booksApi) throw new Error(`${ENTRY_ID} requires the platform books API`);
    if (!contentApi) throw new Error(`${ENTRY_ID} requires the platform content API`);

    const t = createT(ctx);
    booksApi.registerBook({
      id: ENTRY_ID,
      title: t('je.menu.title'),
      route: ROUTE,
      icon: ICON,
      description: t('je.menu.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title: t('je.menu.title'),
      component: ({ ctx: routeCtx }) => (
        <JuniorEncyclopediaPage
          contentApi={contentApi}
          t={createT(routeCtx)}
          locale={routeCtx.locale}
        />
      ),
    });

    cleanup = () => booksApi.unregisterBook(ENTRY_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
