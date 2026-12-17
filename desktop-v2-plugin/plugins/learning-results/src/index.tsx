import manifest from '../manifest.json';
import type {
  ContentApi,
  DashboardApi,
  PluginModule,
  ProgressApi,
} from '../../../shared/pluginTypes';
import { LearningResultsPage } from './LearningResultsPage';
import { createT } from './i18n';

const ENTRY_ID = 'learning-results';
const ROUTE = '/dashboard/learning-results';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const dashboardApi = ctx.getApi<DashboardApi>('dashboard-core');
    const progressApi = ctx.getApi<ProgressApi>('progress-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!dashboardApi) throw new Error('learning-results requires the platform dashboard API');
    if (!progressApi) throw new Error('learning-results requires the platform progress API');
    if (!contentApi) throw new Error('learning-results requires the platform content API');

    const t = createT(ctx);
    const title = t('dashboard.menu.results.title');

    dashboardApi.registerDashboard({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '🏆',
      description: t('dashboard.menu.results.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <LearningResultsPage
          progressApi={progressApi}
          contentApi={contentApi}
          t={createT(routeCtx)}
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
