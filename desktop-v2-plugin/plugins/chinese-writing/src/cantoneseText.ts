// 老桌面版用 opencc-js 做简体→香港繁体转换。插件工程不引入额外依赖，
// 这里保留同签名入口并原样返回；预生成粤语 mp3 可用，TTS 回退由浏览器按 zh-HK 处理。
export function toHkText(text: string): string {
  return text;
}
