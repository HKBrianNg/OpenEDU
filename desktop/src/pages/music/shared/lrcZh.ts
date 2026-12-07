// 把 LRC 整理成 humpty-dumpty.lrc 的 :zh 格式：
// 已有中文行转成 :zh，缺翻译的英文行补空 :zh。
// 桌面端歌词编辑器保存、歌曲新增/导入写歌词时共用。

export function normalizeLrcZhLines(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const hasChinese = (value: string) => /[\u4e00-\u9fff]/.test(value);
  const isMetadata = (value: string) =>
    /以下歌词翻译由|Lyrics by|Composed by|Written by|作词|作曲|制作/.test(value) ||
    value.includes(' - ');
  const isNumeric = (value: string) => /^[\d\s.,!?-]+$/.test(value);
  const parsePlain = (line: string) =>
    line.match(/^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/);
  const parseZh = (line: string) =>
    line.match(/^\[(\d{2}):(\d{2})\.(\d{2,3}):zh\]\s*(.*)$/);
  const timeKey = (mm: string, ss: string, ms: string) => `${mm}:${ss}:${ms}`;
  const makeZhLine = (mm: string, ss: string, ms: string, value: string) =>
    `[${mm}:${ss}.${ms}:zh]${value}`;

  const translatedTimes = new Set<string>();
  lines.forEach((line) => {
    const match = parseZh(line);
    if (match && match[4].trim()) translatedTimes.add(timeKey(match[1], match[2], match[3]));
  });

  const result: string[] = [];
  let lastPlainLine: { index: number; mm: string; ss: string; ms: string } | null = null;

  lines.forEach((line) => {
    const zhMatch = parseZh(line);
    if (zhMatch) {
      result.push(line);
      translatedTimes.add(timeKey(zhMatch[1], zhMatch[2], zhMatch[3]));
      return;
    }

    const match = parsePlain(line);
    if (!match) {
      result.push(line);
      return;
    }

    const [, mm, ss, ms, raw] = match;
    const value = raw.trim();
    if (!value) {
      result.push(line);
      return;
    }

    // 这些文件里中文行是「上一行英文」的翻译，且中文行自己的时间戳是下一行英文的时间。
    if (hasChinese(value) && !isMetadata(value)) {
      if (lastPlainLine) {
        const { index, mm: lastMm, ss: lastSs, ms: lastMs } = lastPlainLine;
        result.splice(index + 1, 0, makeZhLine(lastMm, lastSs, lastMs, raw));
        translatedTimes.add(timeKey(lastMm, lastSs, lastMs));
        lastPlainLine = null;
      } else {
        result.push(makeZhLine(mm, ss, ms, raw));
        translatedTimes.add(timeKey(mm, ss, ms));
      }
      return;
    }

    result.push(line);
    if (!isMetadata(value)) {
      lastPlainLine = { index: result.length - 1, mm, ss, ms };
    }
  });

  const output: string[] = [];
  result.forEach((line) => {
    output.push(line);
    const match = parsePlain(line);
    if (!match) return;
    const [, mm, ss, ms, raw] = match;
    const value = raw.trim();
    if (!value || hasChinese(value) || isMetadata(value) || isNumeric(value)) return;
    const key = timeKey(mm, ss, ms);
    if (translatedTimes.has(key)) return;
    output.push(makeZhLine(mm, ss, ms, ''));
    translatedTimes.add(key);
  });

  return output.join('\n');
}
