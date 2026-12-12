import manifest from '../manifest.json';
import type { BooksApi, ContentApi, PluginModule } from '../../../shared/pluginTypes';
import { BooksPage } from './BooksPage';
import { createT } from './i18n';

const BOOK_ID = 'books-kindergarten-course';
const ROUTE = '/books/kindergarten/course';
const BOOK_NAME = '幼稚园中文课程1';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: BOOK_ID,
  version: manifest.version,
  activate(ctx) {
    const booksApi = ctx.getApi<BooksApi>('books-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!booksApi) throw new Error('books-kindergarten-course requires the platform books API');
    if (!contentApi) throw new Error('books-kindergarten-course requires the platform content API');

    const t = createT(ctx);
    const title = t('books.menu.course.title');

    booksApi.registerBook({
      id: BOOK_ID,
      title,
      route: ROUTE,
      icon: '📖',
      description: t('books.menu.course.desc'),
    });

    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <BooksPage
          contentApi={contentApi}
          t={createT(routeCtx)}
          bookName={BOOK_NAME}
        />
      ),
    });

    cleanup = () => booksApi.unregisterBook(BOOK_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
