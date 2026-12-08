export type Translate = (key: string, fallback?: string) => string;

const FALLBACK: Record<string, string> = {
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
  'tictactoe.turn': '回合',
  'tictactoe.newGame': '新游戏',
  'tictactoe.resetScores': '重置比分',
};

export function createT(base: Translate): Translate {
  return (key, fallback) => base(key, FALLBACK[key] ?? fallback ?? key);
}
