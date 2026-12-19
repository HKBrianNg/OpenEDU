import manifest from '../manifest.json';
import type { ContentApi, DashboardApi, PluginModule } from '../../../shared/pluginTypes';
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

    const contentApi = ctx.getApi<ContentApi>('content-core');
    const promptUrl = contentApi?.assetUrl('AI', 'prompt.json') ?? null;
    const modelsUrl = contentApi?.assetUrl('AI', 'models.json') ?? null;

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
        <OllamaChatPage
          t={createT(routeCtx)}
          locale={routeCtx.locale}
          promptUrl={promptUrl}
          modelsUrl={modelsUrl}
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
