import manifest from '../manifest.json';
import type { ContentApi, EnglishApi, PluginModule } from '../../../shared/pluginTypes';
import { createT } from './i18n';
import { VideoPage } from './VideoPage';

const ENTRY_ID = 'english-video';
const ROUTE = '/english/video';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const englishApi = ctx.getApi<EnglishApi>('english-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!englishApi) throw new Error('english-video requires the platform English API');
    if (!contentApi) throw new Error('english-video requires the platform content API');

    const t = createT(ctx);
    const title = t('english.menu.video.title');

    englishApi.registerEnglish({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '🎬',
      description: t('english.menu.video.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <VideoPage
          contentApi={contentApi}
          t={createT(routeCtx)}
          locale={routeCtx.locale}
        />
      ),
    });

    cleanup = () => englishApi.unregisterEnglish(ENTRY_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
