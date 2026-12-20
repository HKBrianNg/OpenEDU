// 本地文生图工具：文字 -> 本机 ComfyUI 工作流 -> 图片。
// 服务地址、模型与工作流都由用户选；可选模型清单来自内容仓库，插件不内置模型建议。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PluginLocale } from '../../../shared/pluginTypes';
import type { Translate } from './i18n';
import {
  buildCheckpointWorkflow,
  ComfyError,
  DEFAULT_BASE_URL,
  fetchNodeOptions,
  fetchServerInfo,
  injectWorkflow,
  interrupt,
  listTextNodes,
  parseWorkflow,
  randomSeed,
  submitWorkflow,
  waitForImage,
  type ImageRef,
  type NodeOptions,
  type ServerInfo,
  type Workflow,
} from './comfyApi';
import { fetchImageModels, localizedText, type ImageModel } from './imageModels';
import './ImageGenPage.css';

export interface ImageGenPageProps {
  t: Translate;
  locale: PluginLocale;
  modelsUrl: string | null;
}

type Mode = 'checkpoint' | 'workflow';
type Status = 'queued' | 'running' | 'done' | null;

interface HistoryItem {
  id: string;
  url: string;
  filename: string;
  prompt: string;
}

const BASE_URL_KEY = 'openedu-image-gen.base-url.v1';
const CHECKPOINT_KEY = 'openedu-image-gen.checkpoint.v1';

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function readSetting(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeSetting(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式下仅本次会话生效 */
  }
}

function describeError(error: unknown, t: Translate): string {
  if (error instanceof ComfyError) {
    const message = t(`image.error.${error.code}`);
    if (error.code === 'node' || error.code === 'execution' || error.code === 'http') {
      return error.message ? `${message} · ${error.message.slice(0, 220)}` : message;
    }
    return message;
  }
  return t('image.error.http');
}

function formatElapsed(ms: number): string {
  const seconds = ms / 1000;
  return seconds < 60 ? `${seconds.toFixed(1)}s` : `${Math.floor(seconds / 60)}m${Math.round(seconds % 60)}s`;
}

export function ImageGenPage({ t, locale, modelsUrl }: ImageGenPageProps) {
  const [baseUrl, setBaseUrl] = useState(() => readSetting(BASE_URL_KEY, DEFAULT_BASE_URL));
  const [server, setServer] = useState<ServerInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [options, setOptions] = useState<NodeOptions>({ checkpoints: [], samplers: [], schedulers: [] });
  const [nodeWarning, setNodeWarning] = useState('');

  const [mode, setMode] = useState<Mode>('checkpoint');
  const [checkpoint, setCheckpoint] = useState(() => readSetting(CHECKPOINT_KEY, ''));
  const [sampler, setSampler] = useState('euler');
  const [scheduler, setScheduler] = useState('normal');

  const [workflowText, setWorkflowText] = useState('');
  const [workflowError, setWorkflowError] = useState('');
  const [positiveNode, setPositiveNode] = useState('');
  const [negativeNode, setNegativeNode] = useState('');

  const [prompt, setPrompt] = useState('');
  const [negative, setNegative] = useState('');
  const [sizePreset, setSizePreset] = useState('1024x1024');
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [steps, setSteps] = useState(20);
  const [cfg, setCfg] = useState(7);
  const [seedText, setSeedText] = useState('');
  const [randomize, setRandomize] = useState(true);

  const [models, setModels] = useState<ImageModel[]>([]);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [selectedModel, setSelectedModel] = useState('');
  const [notice, setNotice] = useState('');

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [errorHint, setErrorHint] = useState('');
  const [result, setResult] = useState<ImageRef | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const workflow = useMemo(() => parseWorkflow(workflowText), [workflowText]);
  const textNodes = useMemo(() => listTextNodes(workflow), [workflow]);

  useEffect(() => writeSetting(BASE_URL_KEY, baseUrl), [baseUrl]);
  useEffect(() => writeSetting(CHECKPOINT_KEY, checkpoint), [checkpoint]);

  const refresh = useCallback(async () => {
    setChecking(true);
    const controller = new AbortController();
    // 连线状态只看 /system_stats；/object_info 失败不应把服务误标为「未连接」。
    let online = false;
    try {
      const info = await fetchServerInfo(baseUrl, controller.signal);
      setServer(info);
      setError('');
      setErrorHint('');
      online = true;
    } catch (err) {
      setServer(null);
      setOptions({ checkpoints: [], samplers: [], schedulers: [] });
      setNodeWarning('');
      setError(describeError(err, t));
      setErrorHint(err instanceof ComfyError && err.code === 'connection' ? t('image.error.cors') : '');
    }
    if (online) {
      try {
        const nodeOptions = await fetchNodeOptions(baseUrl, controller.signal);
        setOptions(nodeOptions);
        setNodeWarning('');
        setCheckpoint((current) =>
          nodeOptions.checkpoints.includes(current) ? current : (nodeOptions.checkpoints[0] ?? ''),
        );
        setSampler((current) => nodeOptions.samplers.includes(current) ? current : (nodeOptions.samplers[0] ?? 'euler'));
        setScheduler((current) => nodeOptions.schedulers.includes(current) ? current : (nodeOptions.schedulers[0] ?? 'normal'));
      } catch (err) {
        setOptions({ checkpoints: [], samplers: [], schedulers: [] });
        setNodeWarning(`${t('image.model.infoUnavailable')} · ${describeError(err, t)}`);
      }
    }
    setChecking(false);
  }, [baseUrl, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void fetchImageModels(modelsUrl).then(setModels);
  }, [modelsUrl]);

  useEffect(() => {
    if (!workflowText.trim()) {
      setWorkflowError('');
      return;
    }
    if (!workflow) {
      setWorkflowError(t('image.workflow.invalid'));
      return;
    }
    setWorkflowError('');
    setPositiveNode((current) => textNodes.some((n) => n.id === current) ? current : (textNodes[0]?.id ?? ''));
    setNegativeNode((current) => textNodes.some((n) => n.id === current) ? current : '');
  }, [workflow, workflowText, textNodes, t]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const handleSizePreset = (value: string) => {
    setSizePreset(value);
    if (value === 'custom') return;
    const [w, h] = value.split('x').map(Number);
    if (Number.isFinite(w) && Number.isFinite(h)) {
      setWidth(w);
      setHeight(h);
    }
  };

  const handleNumber = (setter: (value: number) => void) => (value: string) => {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) setter(Math.round(parsed));
  };

  const applyModel = (model: ImageModel) => {
    setSelectedModel(model.tag);
    setNotice('');
    setError('');
    setErrorHint('');
    if (typeof model.steps === 'number') setSteps(model.steps);
    if (typeof model.cfg === 'number') setCfg(model.cfg);
    if (typeof model.width === 'number') {
      setWidth(model.width);
      setSizePreset(`${model.width}x${model.height ?? model.width}`);
    }
    if (typeof model.height === 'number') setHeight(model.height);
    if (model.mode === 'workflow') {
      setMode('workflow');
      setNotice(t('image.model.workflowNeeded').replace('{tag}', model.tag));
    } else {
      setMode('checkpoint');
      if (model.checkpoint && options.checkpoints.includes(model.checkpoint)) {
        setCheckpoint(model.checkpoint);
      } else {
        setNotice(t('image.model.notInstalled'));
      }
    }
    // 关掉清单弹窗，否则遮罩挡住页面变化，看起来像「点了没反应」。
    setModelsOpen(false);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setWorkflowText(await file.text());
    setMode('workflow');
  };

  const handleGenerate = async () => {
    if (busy) return;
    setError('');
    setErrorHint('');
    setNotice('');
    if (!prompt.trim()) {
      setError(t('image.error.prompt'));
      return;
    }
    let job: Workflow;
    if (mode === 'checkpoint') {
      if (!checkpoint) {
        setError(t('image.error.checkpoint'));
        return;
      }
      job = buildCheckpointWorkflow({
        checkpoint,
        prompt: prompt.trim(),
        negative: negative.trim(),
        width,
        height,
        steps,
        cfg,
        seed: randomize ? randomSeed() : (Number(seedText) || 0),
        sampler,
        scheduler,
      });
    } else {
      if (!workflow || !positiveNode) {
        setError(t('image.error.workflow'));
        return;
      }
      job = injectWorkflow(workflow, {
        prompt: prompt.trim(),
        negative: negative.trim(),
        positiveNode,
        negativeNode: negativeNode || undefined,
        width,
        height,
        seed: randomize ? randomSeed() : (Number(seedText) || undefined),
        overrideSize: true,
      });
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setStatus('queued');
    setElapsed(0);
    try {
      const submitted = await submitWorkflow(baseUrl, job, uid(), controller.signal);
      setStatus('running');
      const image = await waitForImage(baseUrl, submitted.promptId, controller.signal, setElapsed);
      if (controller.signal.aborted) return;
      setResult(image);
      setStatus('done');
      setHistory((items) => [
        { id: uid(), url: image.url, filename: image.filename, prompt: prompt.trim() },
        ...items,
      ].slice(0, 12));
    } catch (err) {
      if (!controller.signal.aborted) {
        setStatus(null);
        setError(describeError(err, t));
        setErrorHint(err instanceof ComfyError && err.code === 'connection' ? t('image.error.cors') : '');
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    void interrupt(baseUrl).catch(() => undefined);
    setStatus(null);
    setBusy(false);
  };

  const handleDownload = async () => {
    if (!result) return;
    try {
      const response = await fetch(result.url);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = result.filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      setError(t('image.error.http'));
    }
  };

  const statusText = status === 'queued' ? t('image.status.queued')
    : status === 'running' ? `${t('image.status.running')} · ${formatElapsed(elapsed)}`
      : status === 'done' ? `${t('image.status.done')} · ${t('image.status.elapsed')} ${formatElapsed(elapsed)}`
        : '';

  return (
    <div className="image-gen">
      <header className="ig-head">
        <div className="ig-head__brand">
          <span className="ig-head__logo">🖼️</span>
          <div>
            <h2>{t('image.menu.title')}</h2>
            <p>{t('image.menu.desc')}</p>
          </div>
        </div>
        <div className="ig-head__server">
          <label>
            <span>{t('image.server')}</span>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              spellCheck={false}
              aria-label={t('image.server')}
            />
          </label>
          <button type="button" className="ig-btn ig-btn--ghost" onClick={() => void refresh()} disabled={checking}>
            {checking ? t('image.checking') : t('image.refresh')}
          </button>
          <span className={`ig-status ${server ? 'ig-status--on' : 'ig-status--off'}`}>
            {checking ? t('image.checking') : server ? `${t('image.online')}${server.version ? ` · ${t('image.server.version')} ${server.version}` : ''}` : t('image.offline')}
          </span>
        </div>
      </header>

      <p className="ig-local-hint">{t('image.hint.local')}</p>

      {(selectedModel || notice) && (
        <div className="ig-selection">
          {selectedModel && <span className="ig-chip ig-chip--selected">{selectedModel}</span>}
          {notice && <span>{notice}</span>}
        </div>
      )}

      <div className="ig-layout">
        <aside className="ig-panel">
          <section className="ig-card">
            <h3>{t('image.section.model')}</h3>
            {nodeWarning && <p className="ig-error-inline">{nodeWarning}</p>}
            <div className="ig-modes">
              <button
                type="button"
                className={`ig-tab ${mode === 'checkpoint' ? 'is-active' : ''}`}
                onClick={() => setMode('checkpoint')}
              >
                {t('image.mode.checkpoint')}
              </button>
              <button
                type="button"
                className={`ig-tab ${mode === 'workflow' ? 'is-active' : ''}`}
                onClick={() => setMode('workflow')}
              >
                {t('image.mode.workflow')}
              </button>
            </div>

            {mode === 'checkpoint' ? (
              <div className="ig-field">
                <label>{t('image.model.checkpoint')} · {options.checkpoints.length} {t('image.model.installed')}</label>
                <select value={checkpoint} onChange={(e) => setCheckpoint(e.target.value)}>
                  {options.checkpoints.length === 0 && <option value="">—</option>}
                  {options.checkpoints.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                {options.checkpoints.length === 0 && <p className="ig-note ig-note--field">{t('image.model.empty')}</p>}
              </div>
            ) : (
              <div className="ig-workflow">
                <p className="ig-note">{t('image.workflow.hint')}</p>
                <div className="ig-workflow__actions">
                  <button type="button" className="ig-btn ig-btn--ghost" onClick={() => fileRef.current?.click()}>
                    {t('image.workflow.import')}
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".json,application/json"
                    hidden
                    onChange={(e) => {
                      void handleImportFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  {workflow && <span className="ig-chip">{t('image.workflow.loaded')} · {Object.keys(workflow).length} {t('image.workflow.nodes')}</span>}
                </div>
                <textarea
                  className="ig-textarea ig-textarea--json"
                  value={workflowText}
                  onChange={(e) => setWorkflowText(e.target.value)}
                  placeholder={t('image.workflow.placeholder')}
                  spellCheck={false}
                  rows={5}
                />
                {workflowError && <p className="ig-error-inline">{workflowError}</p>}
                {workflow && (
                  <div className="ig-grid ig-grid--2">
                    <div className="ig-field">
                      <label>{t('image.workflow.positive')}</label>
                      <select value={positiveNode} onChange={(e) => setPositiveNode(e.target.value)}>
                        {textNodes.map((node) => <option key={node.id} value={node.id}>{node.id} · {node.text.slice(0, 30)}</option>)}
                      </select>
                    </div>
                    <div className="ig-field">
                      <label>{t('image.workflow.negative')}</label>
                      <select value={negativeNode} onChange={(e) => setNegativeNode(e.target.value)}>
                        <option value="">{t('image.workflow.none')}</option>
                        {textNodes.map((node) => <option key={node.id} value={node.id}>{node.id} · {node.text.slice(0, 30)}</option>)}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            <button type="button" className="ig-link" onClick={() => setModelsOpen(true)}>
              {t('image.model.recommended')} →
            </button>
          </section>

          <section className="ig-card">
            <h3>{t('image.section.prompt')}</h3>
            <textarea
              className="ig-textarea"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t('image.prompt.placeholder')}
              rows={5}
            />
            <div className="ig-field">
              <label>{t('image.prompt.negative')}</label>
              <input value={negative} onChange={(e) => setNegative(e.target.value)} />
            </div>
          </section>

          <section className="ig-card">
            <h3>{t('image.section.params')}</h3>
            <div className="ig-field">
              <label>{t('image.params.size')}</label>
              <select value={sizePreset} onChange={(e) => handleSizePreset(e.target.value)}>
                {['512x512', '768x768', '1024x1024', '1024x768', '768x1024', '1328x1328', 'custom'].map((value) => (
                  <option key={value} value={value}>{value === 'custom' ? t('image.params.size') + ' …' : value}</option>
                ))}
              </select>
            </div>
            <div className="ig-grid ig-grid--2">
              <div className="ig-field">
                <label>{t('image.params.width')}</label>
                <input type="number" min={64} max={4096} step={64} value={width} onChange={(e) => handleNumber((v) => { setWidth(v); setSizePreset('custom'); })(e.target.value)} />
              </div>
              <div className="ig-field">
                <label>{t('image.params.height')}</label>
                <input type="number" min={64} max={4096} step={64} value={height} onChange={(e) => handleNumber((v) => { setHeight(v); setSizePreset('custom'); })(e.target.value)} />
              </div>
              <div className="ig-field">
                <label>{t('image.params.steps')}</label>
                <input type="number" min={1} max={150} value={steps} onChange={(e) => handleNumber(setSteps)(e.target.value)} />
              </div>
              <div className="ig-field">
                <label>{t('image.params.cfg')}</label>
                <input type="number" min={0} max={30} step={0.5} value={cfg} onChange={(e) => {
                  const parsed = Number(e.target.value);
                  if (Number.isFinite(parsed) && parsed >= 0) setCfg(parsed);
                }} />
              </div>
              <div className="ig-field">
                <label>{t('image.params.sampler')}</label>
                <select value={sampler} onChange={(e) => setSampler(e.target.value)}>
                  {(options.samplers.length ? options.samplers : ['euler']).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </div>
              <div className="ig-field">
                <label>{t('image.params.scheduler')}</label>
                <select value={scheduler} onChange={(e) => setScheduler(e.target.value)}>
                  {(options.schedulers.length ? options.schedulers : ['normal']).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </div>
            </div>
            <div className="ig-seed">
              <div className="ig-field">
                <label>{t('image.params.seed')}</label>
                <input
                  value={randomize ? '' : seedText}
                  onChange={(e) => setSeedText(e.target.value.replace(/[^0-9]/g, ''))}
                  disabled={randomize}
                  placeholder={randomize ? t('image.params.random') : ''}
                />
              </div>
              <label className="ig-check">
                <input type="checkbox" checked={randomize} onChange={(e) => setRandomize(e.target.checked)} />
                {t('image.params.random')}
              </label>
            </div>
          </section>

          {error && (
            <div className="ig-error">
              <span>{error}</span>
              {errorHint && <small>{errorHint}</small>}
            </div>
          )}
        </aside>

        <main className="ig-main">
          <section className="ig-card ig-result">
            <div className="ig-result__head">
              <h3>{t('image.section.result')}</h3>
              <div className="ig-result__actions">
                {statusText && <span className="ig-chip ig-chip--status">{statusText}</span>}
                {result && <button type="button" className="ig-btn ig-btn--ghost" onClick={() => void handleDownload()}>{t('image.action.download')}</button>}
              </div>
            </div>
            {result ? (
              <div className="ig-result__image">
                <img src={result.url} alt={prompt} />
                <p>{result.filename}</p>
              </div>
            ) : (
              <div className="ig-result__empty">
                <span>🖼️</span>
                <p>{t('image.status.empty')}</p>
              </div>
            )}
            <div className="ig-generate">
              {busy ? (
                <button type="button" className="ig-btn ig-btn--stop" onClick={handleCancel}>{t('image.action.cancel')}</button>
              ) : (
                <button type="button" className="ig-btn ig-btn--primary" onClick={() => void handleGenerate()}>{t('image.action.generate')}</button>
              )}
            </div>
          </section>

          <section className="ig-card ig-history">
            <div className="ig-result__head">
              <h3>{t('image.history.title')}</h3>
              {history.length > 0 && <button type="button" className="ig-link" onClick={() => setHistory([])}>{t('image.action.clear')}</button>}
            </div>
            {history.length === 0 ? (
              <p className="ig-note">{t('image.history.empty')}</p>
            ) : (
              <div className="ig-thumbs">
                {history.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`ig-thumb ${result?.url === item.url ? 'is-active' : ''}`}
                    onClick={() => setResult({ url: item.url, filename: item.filename, subfolder: '', type: 'output' })}
                    title={item.prompt}
                  >
                    <img src={item.url} alt={item.prompt} />
                  </button>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>

      {modelsOpen && (
        <div className="ig-modal" onClick={() => setModelsOpen(false)} role="presentation">
          <div className="ig-modal__box" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="ig-modal__head">
              <h3>{t('image.model.recommended')}</h3>
              <button type="button" className="ig-btn ig-btn--ghost" onClick={() => setModelsOpen(false)}>×</button>
            </div>
            <p className="ig-note">{t('image.model.listHint')}</p>
            <p className="ig-notice ig-notice--modal">{t('image.model.needInstall')}</p>
            {models.length === 0 && <p className="ig-error-inline">{t('image.model.listEmpty')}</p>}
            <div className="ig-model-list">
              {models.map((model) => (
                <div key={model.tag} className={`ig-model ${selectedModel === model.tag ? 'is-active' : ''}`}>
                  <div className="ig-model__head">
                    <strong>{localizedText(model.label, locale) || model.tag}</strong>
                    {selectedModel === model.tag && <span className="ig-chip">{t('image.model.chosen')}</span>}
                    <button type="button" className="ig-btn ig-btn--small" onClick={() => applyModel(model)}>{t('image.model.choose')}</button>
                  </div>
                  <div className="ig-model__meta">
                    <span>{model.tag}</span>
                    {model.license && <span>{t('image.model.license')}: {model.license}</span>}
                    {model.vram && <span>{t('image.model.vram')}: {model.vram}</span>}
                    {typeof model.steps === 'number' && <span>{t('image.model.steps')}: {model.steps}</span>}
                  </div>
                  <p>{localizedText(model.hint, locale)}</p>
                </div>
              ))}
            </div>
            <p className="ig-model__source">{t('image.model.source')}: AI/image-models.json</p>
          </div>
        </div>
      )}
    </div>
  );
}
