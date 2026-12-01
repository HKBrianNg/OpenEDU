import { zh as tictactoeZh, en as tictactoeEn } from './tictactoe';
import { zh as jungleZh, en as jungleEn } from './jungle';
import { zh as xiangqiZh, en as xiangqiEn } from './xiangqi';
import { zh as checkerZh, en as checkerEn } from './checker';
import { zh as tilematchingZh, en as tilematchingEn } from './tilematching';

export const zh = {
  ...tictactoeZh,
  ...jungleZh,
  ...xiangqiZh,
  ...checkerZh,
  ...tilematchingZh,
};

export const en = {
  ...tictactoeEn,
  ...jungleEn,
  ...xiangqiEn,
  ...checkerEn,
  ...tilematchingEn,
};