import manifest from '../manifest.json';
import type {
  ContentApi,
  EnglishApi,
  PluginModule,
  ProgressApi,
} from '../../../shared/pluginTypes';
import { LearningResultsPage } from './LearningResultsPage';
import { createT } from './i18n';

const ENTRY_ID = 'learning-results';
const ROUTE = '/english/learning-results';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: ENTRY_ID,
  version: manifest.version,
  activate(ctx) {
    const englishApi = ctx.getApi<EnglishApi>('english-core');
    const progressApi = ctx.getApi<ProgressApi>('progress-core');
    const contentApi = ctx.getApi<ContentApi>('content-core');
    if (!englishApi) throw new Error('learning-results requires the platform English API');
    if (!progressApi) throw new Error('learning-results requires the platform progress API');
    if (!contentApi) throw new Error('learning-results requires the platform content API');

    const t = createT(ctx);
    const title = t('english.menu.results.title');

    englishApi.registerEnglish({
      id: ENTRY_ID,
      title,
      route: ROUTE,
      icon: '🏆',
      description: t('english.menu.results.desc'),
    });
    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <LearningResultsPage
          progressApi={progressApi}
          contentApi={contentApi}
          t={createT(routeCtx)}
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
