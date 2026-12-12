import manifest from '../manifest.json';
import type { ContentApi, MusicApi, PluginModule } from '../../../shared/pluginTypes';
import { SONG_CATEGORY } from './categories';
import { createT } from './i18n';
import { SongsPage } from './SongsPage';

const ENTRY_ID = 'music-cn-nursery';
const ROUTE = '/music/cn-nursery';
const COURSE_ID = 'ChineseSongs';
const CATEGORY = SONG_CATEGORY.nursery;
const ICON = '🧸';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const musicApi = ctx.getApi<MusicApi>('music-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!musicApi) throw new Error('music-cn-nursery requires the platform music API');
    if (!contentApi) throw new Error('music-cn-nursery requires the platform content API');

    const t = createT(ctx);
    const title = t('music.menu.cnNursery.title');

    musicApi.registerMusic({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: ICON,
      description: t('music.menu.cnNursery.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <SongsPage
          contentApi={contentApi}
          courseId={COURSE_ID}
          category={CATEGORY}
          titleKey="music.chineseNursery.title"
          subtitleKey="music.chineseNursery.subtitle"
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
