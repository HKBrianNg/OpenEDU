import {
  createPluginTranslator,
  type PluginMessages,
  type PluginTranslate,
} from '../../../shared/pluginI18n';
import type { PluginContext } from '../../../shared/pluginTypes';

export type Translate = PluginTranslate;

const messages: PluginMessages = {
  'zh-CN': {
    'checkers.title': '波子棋',
    'checkers.desc': '与本地 AI 对弈的跳棋游戏',
    'checker.title': '波子棋',
    'checker.win.red': '红方获胜',
    'checker.win.blue': '蓝方获胜',
    'checker.status.thinking': 'AI 思考中…',
    'checker.turn.red': '轮到红方',
    'checker.turn.blue': '轮到蓝方',
    'checker.button.restart': '重新开始',
    'checker.button.undo': '悔棋',
  },
  'zh-TW': {
    'checkers.title': '波子棋',
    'checkers.desc': '與本地 AI 對弈的跳棋遊戲',
    'checker.title': '波子棋',
    'checker.win.red': '紅方獲勝',
    'checker.win.blue': '藍方獲勝',
    'checker.status.thinking': 'AI 思考中…',
    'checker.turn.red': '輪到紅方',
    'checker.turn.blue': '輪到藍方',
    'checker.button.restart': '重新開始',
    'checker.button.undo': '悔棋',
  },
  en: {
    'checkers.title': 'Chinese Checkers',
    'checkers.desc': 'A checkers game against a local AI',
    'checker.title': 'Chinese Checkers',
    'checker.win.red': 'Red wins',
    'checker.win.blue': 'Blue wins',
    'checker.status.thinking': 'AI is thinking…',
    'checker.turn.red': "Red's turn",
    'checker.turn.blue': "Blue's turn",
    'checker.button.restart': 'Restart',
    'checker.button.undo': 'Undo',
  },
};

export function createT(ctx: Pick<PluginContext, 'locale' | 't'>): Translate {
  return createPluginTranslator(ctx.locale, messages, ctx.t);
}
