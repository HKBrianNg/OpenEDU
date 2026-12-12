import manifest from '../manifest.json';
import type { ContentApi, PluginModule, SportsApi } from '../../../shared/pluginTypes';
import {
  DATA_YOUTUBE,
  ENTRY_YOUTUBE,
  ROUTE_YOUTUBE,
} from '../../../shared/sports/constants';
import { createT } from './i18n';
import { SportVideoPage } from './SportVideoPage';

const PLUGIN_ID = 'sports-video';
const ICON = '▶️';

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
    const title = t('sports.menu.video.title');

    sportsApi.registerSport({
      id: ENTRY_YOUTUBE,
      title,
      route: ROUTE_YOUTUBE,
      icon: ICON,
      description: t('sports.menu.video.desc'),
    });
    ctx.registerRoute({
      path: ROUTE_YOUTUBE,
      title,
      component: ({ ctx: routeCtx }) => (
        <SportVideoPage
          contentApi={contentApi}
          locale={routeCtx.locale}
          t={createT(routeCtx)}
          dataFile={DATA_YOUTUBE}
        />
      ),
    });

    cleanup = () => sportsApi.unregisterSport(ENTRY_YOUTUBE);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
