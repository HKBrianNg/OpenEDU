import {
  createPluginTranslator,
  type PluginMessages,
} from '../../../shared/pluginI18n';
import type { PluginContext, PluginTranslate } from '../../../shared/pluginTypes';
import {
  en as hanziEn,
  zh as hanziZh,
  zhTW as hanziZhTw,
} from './hanziMessages';
import {
  en as menuEn,
  zh as menuZh,
  zhTW as menuZhTw,
} from './menuMessages';

export type Translate = PluginTranslate;

const messages: PluginMessages = {
  'zh-CN': { ...hanziZh, ...menuZh },
  'zh-TW': { ...hanziZhTw, ...menuZhTw },
  en: { ...hanziEn, ...menuEn },
};

export function createT(ctx: Pick<PluginContext, 'locale' | 't'>): Translate {
  return createPluginTranslator(ctx.locale, messages, ctx.t);
}
