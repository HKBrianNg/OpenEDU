export type Translate = (key: string, fallback?: string) => string;

const FALLBACK: Record<string, string> = {
  'checkers.title': '波子棋',
  'checkers.desc': '与 AI 对弈的跳棋游戏',
  'checker.title': '波子棋',
  'checker.win.red': '红方获胜',
  'checker.win.blue': '蓝方获胜',
  'checker.status.thinking': 'AI 思考中…',
  'checker.turn.red': '轮到红方',
  'checker.turn.blue': '轮到蓝方',
  'checker.button.restart': '重新开始',
  'checker.button.undo': '悔棋',
};

export function createT(base: Translate): Translate {
  return (key, fallback) => base(key, FALLBACK[key] ?? fallback ?? key);
}
