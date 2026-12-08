export type Translate = (key: string, fallback?: string) => string;

const FALLBACK: Record<string, string> = {
  'tilematching.title': '麻将配对',
  'tilematching.desc': '找出可配对的麻将牌，清空整个牌阵',
  'tilematching.newGame': '新游戏',
  'tilematching.undo': '撤销',
  'tilematching.hint': '提示',
  'tilematching.shuffle': '洗牌',
  'tilematching.steps': '步数',
  'tilematching.remaining': '剩余',
  'tilematching.time': '时间',
  'tilematching.won': '恭喜通关',
  'tilematching.stuck': '没有可配对的牌了',
};

export function createT(base: Translate): Translate {
  return (key, fallback) => base(key, FALLBACK[key] ?? fallback ?? key);
}
