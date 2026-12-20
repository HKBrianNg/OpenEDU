// 与本机 ComfyUI 服务直接对话，不经过平台 IPC，服务地址由用户在界面上设定。
// 端点：/system_stats、/object_info/{node}、/prompt、/history/{id}、/view、/interrupt。

export const DEFAULT_BASE_URL = 'http://localhost:8188';

export interface WorkflowNode {
  class_type: string;
  inputs: Record<string, unknown>;
}

export type Workflow = Record<string, WorkflowNode>;

export interface ServerInfo {
  version: string;
  device?: string;
}

export interface NodeOptions {
  checkpoints: string[];
  samplers: string[];
  schedulers: string[];
}

export interface ImageRef {
  filename: string;
  subfolder: string;
  type: string;
  url: string;
}

export interface GenerationOptions {
  checkpoint: string;
  prompt: string;
  negative: string;
  width: number;
  height: number;
  steps: number;
  cfg: number;
  seed: number;
  sampler: string;
  scheduler: string;
}

export interface TextNode {
  id: string;
  text: string;
}

export interface InjectOptions {
  prompt: string;
  negative: string;
  positiveNode?: string;
  negativeNode?: string;
  width?: number;
  height?: number;
  seed?: number;
  overrideSize?: boolean;
}

export type ComfyErrorCode = 'connection' | 'http' | 'node' | 'execution' | 'timeout' | 'check';

export class ComfyError extends Error {
  constructor(public code: ComfyErrorCode, message: string) {
    super(message);
  }
}

function base(url: string): string {
  return url.trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;
}

function asDict(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ComfyError('connection', error instanceof Error ? error.message : String(error));
  }
  if (!response.ok) throw new ComfyError('http', `HTTP ${response.status}`);
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new ComfyError('http', `HTTP ${response.status}`);
  }
}

async function postJson(url: string, body: unknown, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ComfyError('connection', error instanceof Error ? error.message : String(error));
  }
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (!response.ok) {
    const detail = asDict(parsed)?.error;
    throw new ComfyError('http', typeof detail === 'string' ? `HTTP ${response.status}: ${detail}` : `HTTP ${response.status}`);
  }
  return parsed;
}

function optionList(raw: unknown, key: string): string[] {
  const root = asDict(raw);
  const node = root ? asDict(Object.values(root)[0]) : undefined;
  const input = node ? asDict(node.input) : undefined;
  const required = input ? asDict(input.required) : undefined;
  const entry = required ? required[key] : undefined;
  if (Array.isArray(entry) && Array.isArray(entry[0])) {
    return entry[0].filter((item): item is string => typeof item === 'string');
  }
  return [];
}

export async function fetchServerInfo(url: string, signal?: AbortSignal): Promise<ServerInfo> {
  const data = await getJson(`${base(url)}/system_stats`, signal);
  const root = asDict(data);
  const system = root ? asDict(root.system) : undefined;
  const devices = root && Array.isArray(root.devices) ? root.devices : [];
  const first = devices.map(asDict).find((item) => item !== undefined);
  return {
    version: system && typeof system.comfyui_version === 'string' ? system.comfyui_version : '',
    device: first && typeof first.name === 'string' ? first.name : undefined,
  };
}

export async function fetchNodeOptions(url: string, signal?: AbortSignal): Promise<NodeOptions> {
  const [checkpoint, sampler] = await Promise.all([
    getJson(`${base(url)}/object_info/CheckpointLoaderSimple`, signal),
    getJson(`${base(url)}/object_info/KSampler`, signal),
  ]);
  return {
    checkpoints: optionList(checkpoint, 'ckpt_name'),
    samplers: optionList(sampler, 'sampler_name'),
    schedulers: optionList(sampler, 'scheduler'),
  };
}

/** 简易模式：ComfyUI 默认 SD 工作流（API 格式），适配单文件 checkpoint。 */
export function buildCheckpointWorkflow(o: GenerationOptions): Workflow {
  return {
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: o.checkpoint } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: o.prompt, clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: o.negative, clip: ['4', 1] } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: o.width, height: o.height, batch_size: 1 } },
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed: o.seed,
        steps: o.steps,
        cfg: o.cfg,
        sampler_name: o.sampler,
        scheduler: o.scheduler,
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'OpenEDU', images: ['8', 0] } },
  };
}

/** 校验 ComfyUI「导出（API 格式）」的 JSON。 */
export function parseWorkflow(text: string): Workflow | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const root = asDict(raw);
  if (!root || Object.keys(root).length === 0) return null;
  const workflow: Workflow = {};
  for (const [id, value] of Object.entries(root)) {
    const node = asDict(value);
    if (!node || typeof node.class_type !== 'string') return null;
    const inputs = asDict(node.inputs);
    if (!inputs) return null;
    workflow[id] = { class_type: node.class_type, inputs };
  }
  return workflow;
}

export function listTextNodes(workflow: Workflow | null): TextNode[] {
  if (!workflow) return [];
  return Object.entries(workflow)
    .filter(([, node]) => node.class_type === 'CLIPTextEncode')
    .map(([id, node]) => ({
      id,
      text: typeof node.inputs.text === 'string' ? node.inputs.text : '',
    }));
}

/** 把文字、尺寸与随机种子写进用户导出的 API 工作流。 */
export function injectWorkflow(workflow: Workflow, o: InjectOptions): Workflow {
  const next = JSON.parse(JSON.stringify(workflow)) as Workflow;
  const positive = o.positiveNode ? next[o.positiveNode] : undefined;
  if (positive) positive.inputs.text = o.prompt;
  const negative = o.negativeNode ? next[o.negativeNode] : undefined;
  if (negative) negative.inputs.text = o.negative;
  for (const node of Object.values(next)) {
    if ('seed' in node.inputs && typeof o.seed === 'number') node.inputs.seed = o.seed;
    if (o.overrideSize && node.class_type === 'EmptyLatentImage') {
      if (typeof o.width === 'number') node.inputs.width = o.width;
      if (typeof o.height === 'number') node.inputs.height = o.height;
    }
  }
  return next;
}

export interface SubmitResult {
  promptId: string;
  number?: number;
}

export async function submitWorkflow(
  url: string,
  workflow: Workflow,
  clientId: string,
  signal?: AbortSignal,
): Promise<SubmitResult> {
  const data = await postJson(`${base(url)}/prompt`, { prompt: workflow, client_id: clientId }, signal);
  const root = asDict(data);
  if (root && (typeof root.error === 'string' || (root.node_errors && Object.keys(asDict(root.node_errors) ?? {}).length))) {
    const detail = typeof root.error === 'string' ? root.error : 'node_errors';
    throw new ComfyError('node', detail);
  }
  if (!root || typeof root.prompt_id !== 'string') {
    throw new ComfyError('check', 'missing prompt_id');
  }
  return {
    promptId: root.prompt_id,
    number: typeof root.number === 'number' ? root.number : undefined,
  };
}

export function imageUrl(url: string, ref: Omit<ImageRef, 'url'>): string {
  const params = new URLSearchParams({
    filename: ref.filename,
    subfolder: ref.subfolder || '',
    type: ref.type || 'output',
  });
  return `${base(url)}/view?${params.toString()}`;
}

function findImage(outputs: Record<string, unknown> | undefined): Omit<ImageRef, 'url'> | undefined {
  if (!outputs) return undefined;
  for (const value of Object.values(outputs)) {
    const node = asDict(value);
    const images = node && Array.isArray(node.images) ? node.images : [];
    for (const item of images) {
      const ref = asDict(item);
      if (ref && typeof ref.filename === 'string') {
        return {
          filename: ref.filename,
          subfolder: typeof ref.subfolder === 'string' ? ref.subfolder : '',
          type: typeof ref.type === 'string' ? ref.type : 'output',
        };
      }
    }
  }
  return undefined;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

/** 轮询 /history/{prompt_id} 直到拿到输出图片；取消时由 signal 终止。 */
export async function waitForImage(
  url: string,
  promptId: string,
  signal: AbortSignal,
  onTick?: (elapsedMs: number) => void,
): Promise<ImageRef> {
  const started = Date.now();
  const deadline = started + 10 * 60 * 1000;
  while (!signal.aborted) {
    await delay(800, signal);
    if (signal.aborted) break;
    if (Date.now() > deadline) throw new ComfyError('timeout', 'timeout');
    onTick?.(Date.now() - started);
    const history = await getJson(`${base(url)}/history/${encodeURIComponent(promptId)}`, signal);
    const entry = asDict(asDict(history)?.[promptId]);
    if (!entry) continue;
    const status = asDict(entry.status);
    if (status && status.status_str === 'error') {
      const messages = Array.isArray(status.messages) ? JSON.stringify(status.messages) : '';
      throw new ComfyError('execution', messages.slice(0, 400) || 'execution error');
    }
    const ref = findImage(asDict(entry.outputs));
    if (ref) return { ...ref, url: imageUrl(url, ref) };
  }
  if (signal.aborted) throw new ComfyError('execution', 'cancelled');
  throw new ComfyError('timeout', 'timeout');
}

export async function interrupt(url: string): Promise<void> {
  await postJson(`${base(url)}/interrupt`, {});
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}
