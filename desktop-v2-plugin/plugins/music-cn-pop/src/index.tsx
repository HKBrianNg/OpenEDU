import manifest from '../manifest.json';
import type { ContentApi, MusicApi, PluginModule } from '../../../shared/pluginTypes';
import { SONG_CATEGORY } from './categories';
import { createT } from './i18n';
import { SongsPage } from './SongsPage';

const ENTRY_ID = 'music-cn-pop';
const ROUTE = '/music/cn-pop';
const COURSE_ID = 'ChineseSongs';
const CATEGORY = SONG_CATEGORY.pop;
const ICON = '🎤';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const musicApi = ctx.getApi<MusicApi>('music-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!musicApi) throw new Error('music-cn-pop requires the platform music API');
    if (!contentApi) throw new Error('music-cn-pop requires the platform content API');

    const t = createT(ctx);
    const title = t('music.menu.cnPop.title');

    musicApi.registerMusic({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: ICON,
      description: t('music.menu.cnPop.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <SongsPage
          contentApi={contentApi}
          courseId={COURSE_ID}
          category={CATEGORY}
          titleKey="music.chinesePop.title"
          subtitleKey="music.chinesePop.subtitle"
          t={createT(routeCtx)}
          locale={routeCtx.locale}
        />
      ),
    });

    cleanup = () => musicApi.unregisterMusic(ENTRY_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
