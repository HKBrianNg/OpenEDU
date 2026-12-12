import manifest from '../manifest.json';
import type { ChineseApi, PluginModule } from '../../../shared/pluginTypes';
import { MatchingCardsGame } from './MatchingCardsGame';
import { createT } from './i18n';

const ROUTE = '/chinese/matchingcards';
const PLUGIN_ID = 'chinese-matchingcards';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: PLUGIN_ID,
  version: manifest.version,
  activate(ctx) {
    const chineseApi = ctx.getApi<ChineseApi>('chinese-core');
    if (!chineseApi) throw new Error('chinese-matchingcards requires the platform Chinese API');

    const t = createT(ctx);
    const title = t('chinese.cards.menu.title', '认字卡配对');
    const description = t(
      'chinese.cards.menu.desc',
      '看图找字，答对拿走卡，三分钟内收集最多卡片的玩家获胜',
    );

    chineseApi.registerChinese({
      id: PLUGIN_ID,
      title,
      route: ROUTE,
      icon: '🃏',
      description,
    });

    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <MatchingCardsGame t={createT(routeCtx)} locale={routeCtx.locale} />
      ),
    });

    cleanup = () => chineseApi.unregisterChinese(PLUGIN_ID);
  },
  deactivate() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default plugin;
