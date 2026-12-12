import manifest from '../manifest.json';
import type { DataAdminApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from '../../../shared/dataAdmin/i18n';
import { PhonePage } from '../../../shared/dataAdmin/PhonePage';

const PLUGIN_ID = 'data-admin-phone';
const ROUTE = '/admin/data/phone';
const ICON = '📱';
const MENU_KEY = 'dataAdmin.menu.phone';
const DESC_KEY = 'dataAdmin.desc.phone';
const TITLE_KEY = 'dataAdmin.title.phone';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: PLUGIN_ID,
  version: manifest.version,
  activate(ctx) {
    const dataApi = ctx.getApi<DataAdminApi>('data-admin-core');
    if (!dataApi) throw new Error(`${PLUGIN_ID} requires the platform data admin API`);

    const t = createT(ctx);
    dataApi.registerDataEntry({
      id: PLUGIN_ID,
      title: t(MENU_KEY),
      route: ROUTE,
      icon: ICON,
      description: t(DESC_KEY),
    });
    ctx.registerRoute({
      path: ROUTE,
      title: t(TITLE_KEY),
      component: ({ ctx: routeCtx }) => (
        <PhonePage dataApi={dataApi} t={createT(routeCtx)} />
      ),
    });

    cleanup = () => dataApi.unregisterDataEntry(PLUGIN_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
