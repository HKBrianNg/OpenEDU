import manifest from '../manifest.json';
import type { ContentApi, DataAdminApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from '../../../shared/dataAdmin/i18n';
import { ImageEditPage } from '../../../shared/dataAdmin/ImageEditPage';
import './ImageEditPage.css';

const PLUGIN_ID = 'data-admin-imageedit';
const ROUTE = '/admin/data/imageedit';
const ICON = '🪄';
const MENU_KEY = 'dataAdmin.menu.imageedit';
const DESC_KEY = 'dataAdmin.desc.imageedit';
const TITLE_KEY = 'dataAdmin.title.imageedit';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: PLUGIN_ID,
  version: manifest.version,
  activate(ctx) {
    const dataApi = ctx.getApi<DataAdminApi>('data-admin-core');
    if (!dataApi) throw new Error(`${PLUGIN_ID} requires the platform data admin API`);

    // 可选模型清单来自内容仓库 AI/inpaint-models.json，插件不内置机型建议。
    const contentApi = ctx.getApi<ContentApi>('content-core');
    const modelsUrl = contentApi?.assetUrl('AI', 'inpaint-models.json') ?? null;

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
        <ImageEditPage dataApi={dataApi} t={createT(routeCtx)} modelsUrl={modelsUrl} locale={routeCtx.locale} />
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
