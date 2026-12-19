// 与本机 Ollama 服务直接对话：/api/tags、/api/ps、/api/generate（加载/卸载）、/api/pull、/api/chat（流式）。
// 插件不经过平台 API，服务地址可由用户在界面上修改。

export const DEFAULT_BASE_URL = 'http://localhost:11434';

export interface ModelInfo {
  name: string;
  size: number;
  capabilities?: string[];
  details?: {
    parameter_size?: string;
    quantization_level?: string;
    family?: string;
    capabilities?: string[];
  };
}

export interface RunningModel {
  name: string;
  size?: number;
  size_vram?: number;
  expires_at?: string;
}

export interface ChatChunk {
  model?: string;
  message?: { role?: string; content?: string; thinking?: string };
  thinking?: string;
  done?: boolean;
  error?: string;
}

export interface ChatMessagePayload {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface PullProgress {
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
  error?: string;
}

function base(url: string): string {
  return url.trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

export async function fetchModels(url: string): Promise<ModelInfo[]> {
  const data = (await (await request(`${base(url)}/api/tags`)).json()) as { models?: ModelInfo[] };
  return Array.isArray(data.models) ? data.models : [];
}

export async function fetchRunning(url: string): Promise<RunningModel[]> {
  const data = (await (await request(`${base(url)}/api/ps`)).json()) as { models?: RunningModel[] };
  return Array.isArray(data.models) ? data.models : [];
}

/** 空 prompt 的 generate 只会把模型载入内存，done_reason=load。 */
export async function startModel(url: string, model: string): Promise<void> {
  await request(`${base(url)}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, keep_alive: '5m', stream: false }),
  });
}

/** keep_alive: 0 立即卸载，done_reason=unload。 */
export async function stopModel(url: string, model: string): Promise<void> {
  await request(`${base(url)}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, keep_alive: 0, stream: false }),
  });
}

/** /api/pull 的 NDJSON 进度流：让用户从可选清单直接拉取未安装的模型。 */
export async function pullModel(
  url: string,
  model: string,
  onProgress: (progress: PullProgress) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await request(`${base(url)}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: true }),
    signal,
  });
  const consume = (line: string) => {
    const text = line.trim();
    if (!text) return;
    let chunk: PullProgress;
    try {
      chunk = JSON.parse(text) as PullProgress;
    } catch {
      return; /* 忽略不完整的 NDJSON 行 */
    }
    if (chunk.error) throw new Error(chunk.error);
    onProgress(chunk);
  };
  if (!response.body) {
    consume(await response.text());
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      consume(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
    }
  }
  consume(buffer);
}

export async function streamChat(
  url: string,
  payload: { model: string; messages: ChatMessagePayload[]; think?: boolean; system?: string },
  onChunk: (chunk: ChatChunk) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await request(`${base(url)}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, stream: true }),
    signal,
  });
  if (!response.body) {
    onChunk((await response.json()) as ChatChunk);
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const consume = (line: string) => {
    const text = line.trim();
    if (!text) return;
    try {
      onChunk(JSON.parse(text) as ChatChunk);
    } catch {
      /* 忽略不完整的 NDJSON 行 */
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      consume(buffer.slice(0, index));
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
    }
  }
  consume(buffer);
}

export function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}
