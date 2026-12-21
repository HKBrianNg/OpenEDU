// 极简本机文生图：只跟 sd-server 的 OpenAI 兼容端点对话。
// GET /v1/models 检查连线，POST /v1/images/generations 送 prompt 拿回 b64_json。

export const DEFAULT_BASE_URL = 'http://127.0.0.1:1234';

export type SimpleErrorCode = 'connection' | 'http' | 'empty';

export class SimpleError extends Error {
  constructor(public code: SimpleErrorCode, message: string) {
    super(message);
  }
}

export interface GeneratedImage {
  dataUrl: string;
  format: string;
}

function base(url: string): string {
  return url.trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;
}

function asDict(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    if (init?.signal?.aborted) throw err;
    throw new SimpleError('connection', err instanceof Error ? err.message : String(err));
  }
  if (!response.ok) throw new SimpleError('http', `HTTP ${response.status}`);
  return response;
}

/** 服务在线就返回模型清单（极简界面只用来显示数量）。 */
export async function checkServer(url: string, signal?: AbortSignal): Promise<string[]> {
  const data = asDict(await (await request(`${base(url)}/v1/models`, { signal })).json());
  const items = data && Array.isArray(data.data) ? data.data : [];
  return items.flatMap((item): string[] => {
    const entry = asDict(item);
    return entry && typeof entry.id === 'string' ? [entry.id] : [];
  });
}

/** 只送一段文字；尺寸、步数等一律用 sd-server 启动时的设定。 */
export async function generateImage(
  url: string,
  prompt: string,
  signal?: AbortSignal,
): Promise<GeneratedImage> {
  const response = await request(`${base(url)}/v1/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, n: 1 }),
    signal,
  });
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new SimpleError('http', 'invalid JSON');
  }
  const root = asDict(data);
  const list = root && Array.isArray(root.data) ? root.data : [];
  const first = list.map(asDict).find((item) => item !== undefined);
  const b64 = first && typeof first.b64_json === 'string' ? first.b64_json : '';
  if (!b64) throw new SimpleError('empty', 'no image');
  const format = root && typeof root.output_format === 'string' && /^[a-z]+$/i.test(root.output_format)
    ? root.output_format
    : 'png';
  return { dataUrl: `data:image/${format};base64,${b64}`, format };
}
