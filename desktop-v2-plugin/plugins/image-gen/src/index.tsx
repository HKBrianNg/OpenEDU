import manifest from '../manifest.json';
import type { ContentApi, DataAdminApi, PluginModule } from '../../../shared/pluginTypes';
import { createT as createAdminT } from '../../../shared/dataAdmin/i18n';
import { ImageGenPage } from './ImageGenPage';
import { createT } from './i18n';

const ENTRY_ID = 'image-gen';
const ROUTE = '/admin/data/imagegen';
const ICON = '🖼️';
const MENU_KEY = 'dataAdmin.menu.imagegen';
const DESC_KEY = 'dataAdmin.desc.imagegen';
const TITLE_KEY = 'dataAdmin.title.imagegen';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const dataApi = ctx.getApi<DataAdminApi>('data-admin-core');
    if (!dataApi) throw new Error(`${ENTRY_ID} requires the platform data admin API`);

    // 可选模型清单放在内容仓库，新增模型不必重打插件。
    const contentApi = ctx.getApi<ContentApi>('content-core');
    const modelsUrl = contentApi?.assetUrl('AI', 'image-models.json') ?? null;

    const t = createAdminT(ctx);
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
      component: ({ ctx: routeCtx }) => (
        <ImageGenPage t={createT(routeCtx)} locale={routeCtx.locale} modelsUrl={modelsUrl} />
      ),
    });

    cleanup = () => dataApi.unregisterDataEntry(ENTRY_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
