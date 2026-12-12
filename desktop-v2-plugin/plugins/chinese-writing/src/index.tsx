import manifest from '../manifest.json';
import type { ChineseApi, PluginModule } from '../../../shared/pluginTypes';
import { HanziWriting } from './HanziWriting';
import { createT } from './i18n';

const ROUTE = '/chinese/writing';
const PLUGIN_ID = 'chinese-writing';

let cleanup: (() => void) | undefined;

const plugin: PluginModule = {
  id: PLUGIN_ID,
  version: manifest.version,
  activate(ctx) {
    const chineseApi = ctx.getApi<ChineseApi>('chinese-core');
    if (!chineseApi) throw new Error('chinese-writing requires the platform Chinese API');

    const t = createT(ctx);
    const title = t('chinese.menu.writing.title', '汉字书写');
    const description = t(
      'chinese.menu.writing.desc',
      '田字格里看笔顺、描红、默写，一笔一画学写小学常用字',
    );

    chineseApi.registerChinese({
      id: PLUGIN_ID,
      title,
      route: ROUTE,
      icon: '✏️',
      description,
    });

    ctx.registerRoute({
      path: ROUTE,
      title,
      component: ({ ctx: routeCtx }) => (
        <HanziWriting t={createT(routeCtx)} locale={routeCtx.locale} />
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
