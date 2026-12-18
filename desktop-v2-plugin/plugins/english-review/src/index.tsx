import manifest from '../manifest.json';
import type {
  ContentApi,
  DashboardApi,
  PluginModule,
  ProgressApi,
} from '../../../shared/pluginTypes';
import { EnglishReviewPage } from './EnglishReviewPage';
import { createT } from './i18n';

const ENTRY_ID = 'english-review';
const ROUTE = '/dashboard/english-review';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const dashboardApi = ctx.getApi<DashboardApi>('dashboard-core');
    const progressApi = ctx.getApi<ProgressApi>('progress-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!dashboardApi) throw new Error('english-review requires the platform dashboard API');
    if (!progressApi) throw new Error('english-review requires the platform progress API');
    if (!contentApi) throw new Error('english-review requires the platform content API');

    const t = createT(ctx);
    const title = t('review.menu.title');

    dashboardApi.registerDashboard({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '📝',
      description: t('review.menu.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <EnglishReviewPage
          progressApi={progressApi}
          contentApi={contentApi}
          t={createT(routeCtx)}
          locale={routeCtx.locale}
        />
      ),
    });

    cleanup = () => dashboardApi.unregisterDashboard(ENTRY_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
