// 本机简易修补服务（IOPaint / LaMa 一类）：不导入工作流、不拼节点，
// 只做「选模型 → 由服务把权重下载到本机 → 送原图与遮罩 → 拿回成品」。
// 端点：GET /api/v1/model、POST /api/v1/model、GET /api/v1/server-config、POST /api/v1/inpaint。

export const DEFAULT_INPAINT_URL = 'http://127.0.0.1:8080';

export interface ModelInfo {
  name: string;
  path: string;
  model_type: string;
  need_prompt?: boolean;
}

/** 可选清单来自内容仓库 AI/inpaint-models.json，插件不内置机型建议。 */
export interface ModelOption {
  tag: string;
  label: string;
  hint: string;
  prompt: boolean;
}

export type AiErrorCode = 'connection' | 'http' | 'empty' | 'check';

export class AiError extends Error {
  constructor(public code: AiErrorCode, message: string) {
    super(message);
  }
}

function asDict(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? fallback : String(value);
}

export function baseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '') || DEFAULT_INPAINT_URL;
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new AiError('connection', error instanceof Error ? error.message : String(error));
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AiError('http', `HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }
  return response;
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await request(url, { signal });
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new AiError('check', `invalid JSON from ${url}`);
  }
}

function parseModelInfo(value: unknown): ModelInfo | null {
  const row = asDict(value);
  if (!row) return null;
  const name = asString(row.name);
  if (!name) return null;
  return {
    name,
    path: asString(row.path),
    model_type: asString(row.model_type),
    need_prompt: row.need_prompt === true,
  };
}

/** 服务当前加载的模型；也用来当连线检测。 */
export async function fetchCurrentModel(url: string, signal?: AbortSignal): Promise<ModelInfo> {
  const info = parseModelInfo(await getJson(`${baseUrl(url)}/api/v1/model`, signal));
  if (!info) throw new AiError('check', 'missing model info');
  return info;
}

/** 本机已经装好的模型清单（由服务扫描模型目录得出）。 */
export async function fetchInstalledModels(url: string, signal?: AbortSignal): Promise<ModelInfo[]> {
  const root = asDict(await getJson(`${baseUrl(url)}/api/v1/server-config`, signal));
  const rows = Array.isArray(root?.modelInfos) ? root.modelInfos : [];
  return rows.map(parseModelInfo).filter((item): item is ModelInfo => item !== null);
}

/** 切换模型；服务会自动把权重下载到本机，等同于「安装」。 */
export async function switchModel(url: string, name: string, signal?: AbortSignal): Promise<ModelInfo> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl(url)}/api/v1/model`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AiError('connection', error instanceof Error ? error.message : String(error));
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AiError('http', `HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }
  const info = parseModelInfo(await response.json().catch(() => undefined));
  if (!info) throw new AiError('check', 'missing model info');
  return info;
}

/** 三语标签与说明都写在内容仓库，UI 只负责展示清单让用户自己选。 */
export async function fetchModelOptions(assetUrl: string | null, locale: string): Promise<ModelOption[]> {
  if (!assetUrl) return [];
  try {
    const response = await fetch(assetUrl, { cache: 'no-store' });
    if (!response.ok) return [];
    const root = asDict(await response.json());
    const rows = Array.isArray(root?.models) ? root.models : [];
    return rows.flatMap((value): ModelOption[] => {
      const row = asDict(value);
      if (!row) return [];
      const tag = asString(row.tag);
      if (!tag) return [];
      const label = asDict(row.label);
      const hint = asDict(row.hint);
      return [{
        tag,
        label: asString(label?.[locale] ?? label?.['zh-CN'] ?? label?.en, tag),
        hint: asString(hint?.[locale] ?? hint?.['zh-CN'] ?? hint?.en),
        prompt: row.prompt === true,
      }];
    });
  } catch {
    return [];
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      if (!value) reject(new AiError('empty', 'empty image'));
      else resolve(value);
    };
    reader.onerror = () => reject(new AiError('check', 'Failed to decode result image'));
    reader.readAsDataURL(blob);
  });
}

/** 只需送 image 与 mask（dataUrl），其余参数服务都有默认值；diffusion 模型才需要提示词。 */
export async function inpaint(
  url: string,
  imageDataUrl: string,
  maskDataUrl: string,
  options: { prompt?: string; negativePrompt?: string },
  signal?: AbortSignal,
): Promise<string> {
  const response = await request(`${baseUrl(url)}/api/v1/inpaint`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image: imageDataUrl,
      mask: maskDataUrl,
      prompt: options.prompt ?? '',
      negative_prompt: options.negativePrompt ?? '',
    }),
    signal,
  });
  const blob = await response.blob();
  if (!blob.size) throw new AiError('empty', 'server returned no image');
  return blobToDataUrl(blob);
}
