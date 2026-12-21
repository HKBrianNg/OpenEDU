import manifest from '../manifest.json';
import type { DataAdminApi, PluginModule } from '../../../shared/pluginTypes';
import { SimpleImagePage } from './SimpleImagePage';
import { createT } from './i18n';

const ENTRY_ID = 'image-gen-lite';
const ROUTE = '/admin/data/imagegen-lite';
const ICON = '🎨';
const MENU_KEY = 'simple.menu.title';
const DESC_KEY = 'simple.menu.desc';
const TITLE_KEY = 'simple.title';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const dataApi = ctx.getApi<DataAdminApi>('data-admin-core');
    if (!dataApi) throw new Error(`${ENTRY_ID} requires the platform data admin API`);

    const t = createT(ctx);
    dataApi.registerDataEntry({
      id: ENTRY_ID,
      title: t(MENU_KEY),
      route: ROUTE,
      icon: ICON,
      description: t(DESC_KEY),
    });
    ctx.registerRoute({
      path: ROUTE,
      title: t(TITLE_KEY),
      component: ({ ctx: routeCtx }) => <SimpleImagePage t={createT(routeCtx)} />,
    });

    cleanup = () => dataApi.unregisterDataEntry(ENTRY_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
