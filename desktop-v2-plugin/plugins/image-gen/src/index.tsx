import manifest from '../manifest.json';
import type { ContentApi, DashboardApi, PluginModule } from '../../../shared/pluginTypes';
import { ImageGenPage } from './ImageGenPage';
import { createT } from './i18n';

const ENTRY_ID = 'image-gen';
const ROUTE = '/dashboard/image-gen';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const dashboardApi = ctx.getApi<DashboardApi>('dashboard-core');
    if (!dashboardApi) throw new Error('image-gen requires the platform dashboard API');

    // 可选模型清单放在内容仓库，新增模型不必重打插件。
    const contentApi = ctx.getApi<ContentApi>('content-core');
    const modelsUrl = contentApi?.assetUrl('AI', 'image-models.json') ?? null;

    const t = createT(ctx);
    const title = t('image.menu.title');

    dashboardApi.registerDashboard({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '🖼️',
      description: t('image.menu.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <ImageGenPage t={createT(routeCtx)} locale={routeCtx.locale} modelsUrl={modelsUrl} />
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
