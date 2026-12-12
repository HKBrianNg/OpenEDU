import manifest from '../manifest.json';
import type { ContentApi, PluginModule, SportsApi } from '../../../shared/pluginTypes';
import {
  DATA_WECHAT,
  ENTRY_WECHAT,
  ROUTE_WECHAT,
} from '../../../shared/sports/constants';
import { createT } from './i18n';
import { WeChatVideoPage } from './WeChatVideoPage';

const PLUGIN_ID = 'sports-wechat';
const ICON = '📱';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: PLUGIN_ID,
  version: manifest.version,
  activate(ctx) {
    const sportsApi = ctx.getApi<SportsApi>('sports-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!sportsApi) throw new Error(`${PLUGIN_ID} requires the platform sports API`);
    if (!contentApi) throw new Error(`${PLUGIN_ID} requires the platform content API`);

    const t = createT(ctx);
    const title = t('sports.menu.wechat.title');

    sportsApi.registerSport({
      id: ENTRY_WECHAT,
      title,
      route: ROUTE_WECHAT,
      icon: ICON,
      description: t('sports.menu.wechat.desc'),
    });
    ctx.registerRoute({
      path: ROUTE_WECHAT,
      title,
      component: ({ ctx: routeCtx }) => (
        <WeChatVideoPage
          contentApi={contentApi}
          locale={routeCtx.locale}
          t={createT(routeCtx)}
          dataFile={DATA_WECHAT}
        />
      ),
    });

    cleanup = () => sportsApi.unregisterSport(ENTRY_WECHAT);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
