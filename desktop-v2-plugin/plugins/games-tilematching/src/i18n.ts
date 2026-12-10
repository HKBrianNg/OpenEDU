import {
  createPluginTranslator,
  type PluginMessages,
  type PluginTranslate,
} from '../../../shared/pluginI18n';
import type { PluginContext } from '../../../shared/pluginTypes';

export type Translate = PluginTranslate;

const messages: PluginMessages = {
  'zh-CN': {
    'tilematching.title': '麻将配对',
    'tilematching.desc': '找出可配对的麻将牌，清空整个牌阵',
    'tilematching.newGame': '新游戏',
    'tilematching.undo': '撤销',
    'tilematching.hint': '提示',
    'tilematching.shuffle': '洗牌',
    'tilematching.steps': '步数',
    'tilematching.remaining': '剩余',
    'tilematching.time': '时间',
    'tilematching.seconds': '秒',
    'tilematching.won': '恭喜通关',
    'tilematching.stuck': '没有可配对的牌了',
    'tilematching.score': '得分',
    'tilematching.backToLobby': '返回游戏',
  },
  'zh-TW': {
    'tilematching.title': '麻將配對',
    'tilematching.desc': '找出可配對的麻將牌，清空整個牌陣',
    'tilematching.newGame': '新遊戲',
    'tilematching.undo': '復原',
    'tilematching.hint': '提示',
    'tilematching.shuffle': '洗牌',
    'tilematching.steps': '步數',
    'tilematching.remaining': '剩餘',
    'tilematching.time': '時間',
    'tilematching.seconds': '秒',
    'tilematching.won': '恭喜通關！',
    'tilematching.stuck': '沒有可配對的牌了',
    'tilematching.score': '得分',
    'tilematching.backToLobby': '返回遊戲',
  },
  en: {
    'tilematching.title': 'Tile Matching',
    'tilematching.desc': 'Match all pairs and clear the board',
    'tilematching.newGame': 'New Game',
    'tilematching.undo': 'Undo',
    'tilematching.hint': 'Hint',
    'tilematching.shuffle': 'Shuffle',
    'tilematching.steps': 'Steps',
    'tilematching.remaining': 'Left',
    'tilematching.time': 'Time',
    'tilematching.seconds': 's',
    'tilematching.won': 'Congratulations! You win!',
    'tilematching.stuck': 'No moves available',
    'tilematching.score': 'Score',
    'tilematching.backToLobby': 'Back to Games',
  },
};

export function createT(ctx: Pick<PluginContext, 'locale' | 't'>): Translate {
  return createPluginTranslator(ctx.locale, messages, ctx.t);
}
