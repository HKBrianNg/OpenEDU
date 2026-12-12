import manifest from '../manifest.json';
import type { PluginModule, WebAdminApi } from '../../../shared/pluginTypes';
import { createT } from '../../../shared/webAdmin/i18n';
import { LogsPage } from '../../../shared/webAdmin/LogsPage';

const PLUGIN_ID = 'web-admin-logs';
const ROUTE = '/admin/web/logs';
const ICON = '📜';
const TITLE_KEY = 'webAdmin.page.logs.title';
const DESC_KEY = 'webAdmin.page.logs.desc';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: PLUGIN_ID,
  version: manifest.version,
  activate(ctx) {
    const webApi = ctx.getApi<WebAdminApi>('web-admin-core');
    if (!webApi) throw new Error(`${PLUGIN_ID} requires the platform web admin API`);

    const t = createT(ctx);
    webApi.registerWebEntry({
      id: PLUGIN_ID,
      title: t(TITLE_KEY),
      route: ROUTE,
      icon: ICON,
      description: t(DESC_KEY),
    });
    ctx.registerRoute({
      path: ROUTE,
      title: t(TITLE_KEY),
      component: ({ ctx: routeCtx }) => (
        <LogsPage webApi={webApi} t={createT(routeCtx)} />
      ),
    });

    cleanup = () => webApi.unregisterWebEntry(PLUGIN_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
