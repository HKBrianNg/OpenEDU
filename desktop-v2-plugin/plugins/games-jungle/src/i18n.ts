import {
  createPluginTranslator,
  type PluginMessages,
  type PluginTranslate,
} from '../../../shared/pluginI18n';
import type { PluginContext } from '../../../shared/pluginTypes';

export type Translate = PluginTranslate;

const messages: PluginMessages = {
  'zh-CN': {
    'jungle.title': '斗兽棋',
    'jungle.desc': '经典动物棋，老鼠吃大象',
    'jungle.description': '经典动物棋，老鼠吃大象',
    'jungle.status.redTurn': '红方走棋',
    'jungle.status.aiThinking': 'AI思考中...',
    'jungle.status.aiNoMove': 'AI无棋可走，红方胜利',
    'jungle.status.aiWin': '蓝方AI获胜！',
    'jungle.status.redWin': '红方获胜！',
    'jungle.btn.reset': '重新开局',
    'jungle.btn.exitLobby': '返回大厅',
    'jungle.hint': '点击棋子显示可行点｜绿色=空位，红色=可吃子；狮虎横跳河，河里有鼠阻挡则不能跳',
  },
  'zh-TW': {
    'jungle.title': '鬥獸棋',
    'jungle.desc': '經典動物棋，老鼠吃大象',
    'jungle.description': '經典動物棋，老鼠吃大象',
    'jungle.status.redTurn': '紅方走棋',
    'jungle.status.aiThinking': 'AI 思考中...',
    'jungle.status.aiNoMove': 'AI 無棋可走，紅方獲勝',
    'jungle.status.aiWin': '藍方 AI 獲勝！',
    'jungle.status.redWin': '紅方獲勝！',
    'jungle.btn.reset': '重新開局',
    'jungle.btn.exitLobby': '返回大廳',
    'jungle.hint': '點擊棋子顯示可行點｜綠色=空位，紅色=可吃子；獅虎可橫跳河，河裡有鼠阻擋則不能跳',
  },
  en: {
    'jungle.title': 'Jungle',
    'jungle.desc': 'Classic animal chess, rat eats elephant',
    'jungle.description': 'Classic animal chess, rat eats elephant',
    'jungle.status.redTurn': "Red's turn",
    'jungle.status.aiThinking': 'AI thinking…',
    'jungle.status.aiNoMove': 'AI has no moves, Red wins',
    'jungle.status.aiWin': 'Blue AI wins!',
    'jungle.status.redWin': 'Red wins!',
    'jungle.btn.reset': 'New Game',
    'jungle.btn.exitLobby': 'Back to Games',
    'jungle.hint': 'Click a piece to see valid moves | Green=empty, Red=capture; Lion/Tiger can jump over the river unless a mouse blocks',
  },
};

export function createT(ctx: Pick<PluginContext, 'locale' | 't'>): Translate {
  return createPluginTranslator(ctx.locale, messages, ctx.t);
}
