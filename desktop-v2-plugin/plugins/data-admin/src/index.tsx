import manifest from '../manifest.json';
import type { ContentApi, DataAdminApi, PluginModule } from '../../../shared/pluginTypes';
import { DataAdminPage } from './DataAdminPage';
import { createT } from './i18n';

const PLUGIN_ID = 'data-admin';
const ROUTE = '/admin/data/data-admin';
const ICON = '🗂️';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: PLUGIN_ID,
  version: manifest.version,
  activate(ctx) {
    const dataApi = ctx.getApi<DataAdminApi>('data-admin-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!dataApi) throw new Error(`${PLUGIN_ID} requires the platform data admin API`);
    if (!contentApi) throw new Error(`${PLUGIN_ID} requires the platform content API`);

    const t = createT(ctx);
    dataApi.registerDataEntry({
      id: PLUGIN_ID,
      title: t('dataAdmin.menuTitle'),
      route: ROUTE,
      icon: ICON,
      description: t('dataAdmin.menuDesc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title: t('dataAdmin.title'),
      component: ({ ctx: routeCtx }) => (
        <DataAdminPage dataApi={dataApi} contentApi={contentApi} t={createT(routeCtx)} />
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
