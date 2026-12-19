import manifest from '../manifest.json';
import type { DashboardApi, PluginModule } from '../../../shared/pluginTypes';
import { OllamaChatPage } from './OllamaChatPage';
import { createT } from './i18n';

const ENTRY_ID = 'ollama-chat';
const ROUTE = '/dashboard/ollama-chat';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const dashboardApi = ctx.getApi<DashboardApi>('dashboard-core');
    if (!dashboardApi) throw new Error('ollama-chat requires the platform dashboard API');

    const t = createT(ctx);
    const title = t('ollama.menu.title');

    dashboardApi.registerDashboard({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '🤖',
      description: t('ollama.menu.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <OllamaChatPage t={createT(routeCtx)} locale={routeCtx.locale} />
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
