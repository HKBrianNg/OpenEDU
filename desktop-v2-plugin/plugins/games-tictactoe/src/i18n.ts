import {
  createPluginTranslator,
  type PluginMessages,
  type PluginTranslate,
} from '../../../shared/pluginI18n';
import type { PluginContext } from '../../../shared/pluginTypes';

export type Translate = PluginTranslate;

const messages: PluginMessages = {
  'zh-CN': {
    'tictactoe.title': '井字棋',
    'tictactoe.desc': '对战 AI 或双人本地对局',
    'tictactoe.vsAI': '对战 AI',
    'tictactoe.local': '双人本地',
    'tictactoe.you': '你',
    'tictactoe.ai': 'AI',
    'tictactoe.draw': '平局',
    'tictactoe.youWin': '你赢了',
    'tictactoe.aiWins': 'AI 赢了',
    'tictactoe.wins': '获胜',
    'tictactoe.yourTurn': '轮到你',
    'tictactoe.aiThinking': 'AI 思考中…',
    'tictactoe.turn': '的回合',
    'tictactoe.newGame': '新游戏',
    'tictactoe.resetScores': '重置比分',
  },
  'zh-TW': {
    'tictactoe.title': '井字棋',
    'tictactoe.desc': '對戰 AI 或雙人本機對局',
    'tictactoe.vsAI': '對戰 AI',
    'tictactoe.local': '雙人本機',
    'tictactoe.you': '你',
    'tictactoe.ai': 'AI',
    'tictactoe.draw': '平手',
    'tictactoe.youWin': '你贏了！',
    'tictactoe.aiWins': 'AI 贏了！',
    'tictactoe.wins': '獲勝！',
    'tictactoe.yourTurn': '你的回合',
    'tictactoe.aiThinking': 'AI 思考中…',
    'tictactoe.turn': '的回合',
    'tictactoe.newGame': '新遊戲',
    'tictactoe.resetScores': '重設比分',
  },
  en: {
    'tictactoe.title': 'Tic Tac Toe',
    'tictactoe.desc': 'Play against AI or a local player',
    'tictactoe.vsAI': 'VS AI',
    'tictactoe.local': 'Local 2P',
    'tictactoe.you': 'You',
    'tictactoe.ai': 'AI',
    'tictactoe.draw': 'Draw',
    'tictactoe.youWin': 'You win!',
    'tictactoe.aiWins': 'AI wins!',
    'tictactoe.wins': ' wins!',
    'tictactoe.yourTurn': 'Your turn',
    'tictactoe.aiThinking': 'AI thinking…',
    'tictactoe.turn': "'s turn",
    'tictactoe.newGame': 'New Game',
    'tictactoe.resetScores': 'Reset Scores',
  },
};

export function createT(ctx: Pick<PluginContext, 'locale' | 't'>): Translate {
  return createPluginTranslator(ctx.locale, messages, ctx.t);
}
