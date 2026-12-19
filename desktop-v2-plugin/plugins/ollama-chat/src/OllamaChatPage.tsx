// 本地 Ollama 插件：模型启动/停止与批量多选、流式对话、常问词维护。
// 服务地址可由用户修改；插件不依赖平台 IPC，直接用 fetch 访问本机 11434。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PluginLocale } from '../../../shared/pluginTypes';
import type { Translate } from './i18n';
import {
  DEFAULT_BASE_URL,
  fetchModels,
  fetchRunning,
  formatSize,
  pullModel,
  startModel,
  stopModel,
  streamChat,
  type ChatMessagePayload,
  type ModelInfo,
  type PullProgress,
} from './api';
import {
  fetchRecommendedModels,
  localizedText,
  type RecommendedModel,
} from './recommendedModels';
import {
  clearQuickPrompts,
  defaultQuickPrompts,
  fetchPromptDefaults,
  hasSavedQuickPrompts,
  loadQuickPrompts,
  saveQuickPrompts,
  type QuickPrompt,
} from './quickPrompts';
import './OllamaChatPage.css';

export interface OllamaChatPageProps {
  t: Translate;
  locale: PluginLocale;
  promptUrl: string | null;
  modelsUrl: string | null;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  error?: boolean;
}

const BASE_URL_KEY = 'openedu-ollama-chat.base-url.v1';
const CHAT_MODEL_KEY = 'openedu-ollama-chat.chat-model.v1';
const THINK_KEY = 'openedu-ollama-chat.think.v1';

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

/** 从 details.parameter_size（如 4.0B / 0.6B）解析参数规模，用来挑默认模型。 */
function parameterScale(item: ModelInfo): number {
  const raw = item.details?.parameter_size ?? '';
  const match = raw.match(/([\d.]+)\s*B/i);
  return match ? Number.parseFloat(match[1]) || 0 : 0;
}

/** 默认优先用参数量最大的模型；小模型只适合窄任务，事实问答容易胡说。 */
function preferredModel(list: ModelInfo[]): string {
  const best = list.reduce<ModelInfo | null>(
    (current, item) =>
      !current || parameterScale(item) > parameterScale(current) ? item : current,
    null,
  );
  return best?.name ?? list[0]?.name ?? '';
}

/** Ollama 的 stage 是英文状态串，映射成可读的本地化阶段名。 */
function stageLabel(status: string | undefined, t: Translate): string {
  if (!status) return t('ollama.models.pulling');
  if (status === 'pulling manifest') return t('ollama.models.stage.manifest');
  if (/verifying/i.test(status)) return t('ollama.models.stage.verify');
  if (/writing/i.test(status)) return t('ollama.models.stage.write');
  if (status === 'success') return t('ollama.models.stage.done');
  if (status.startsWith('pulling ')) {
    return `${t('ollama.models.stage.download')} ${status.slice(8, 18)}`;
  }
  return status;
}

function langLabel(code: string, t: Translate): string {
  const key = `ollama.models.lang.${code}`;
  const value = t(key);
  return value === key ? code : value;
}

function describeError(cause: unknown, t: Translate): string {
  const text = cause instanceof Error ? cause.message : String(cause ?? '');
  if (/^HTTP \d+/.test(text)) return `${t('ollama.error.http')} (${text})`;
  const hint =
    typeof window !== 'undefined' && window.location.protocol === 'file:'
      ? ` · ${t('ollama.error.cors')}`
      : '';
  return `${t('ollama.error.connection')}${hint}`;
}

export function OllamaChatPage({ t, locale, promptUrl, modelsUrl }: OllamaChatPageProps) {
  const [baseUrl, setBaseUrl] = useState(() => readSetting(BASE_URL_KEY, DEFAULT_BASE_URL));
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [running, setRunning] = useState<string[]>([]);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [activeModel, setActiveModel] = useState(() => readSetting(CHAT_MODEL_KEY, ''));
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  // 默认让思考进折叠区：qwen3 这类模型关掉 think 时反而把推理独白写进正文。
  const [think, setThink] = useState(() => readSetting(THINK_KEY, '') !== '0');
  const [prompts, setPrompts] = useState<QuickPrompt[]>(() => loadQuickPrompts(locale));
  const [promptDefaults, setPromptDefaults] = useState<string[]>(
    () => defaultQuickPrompts(locale).map((item) => item.text),
  );
  const [promptFromFile, setPromptFromFile] = useState(false);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recommended, setRecommended] = useState<RecommendedModel[]>([]);
  const [showModels, setShowModels] = useState(false);
  const [pulling, setPulling] = useState<string | null>(null);
  const [pullProgress, setPullProgress] = useState<PullProgress | null>(null);
  const [pullError, setPullError] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const pullAbortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const draftRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => writeSetting(BASE_URL_KEY, baseUrl), [baseUrl]);
  useEffect(() => writeSetting(CHAT_MODEL_KEY, activeModel), [activeModel]);
  useEffect(() => writeSetting(THINK_KEY, think ? '1' : '0'), [think]);

  // 默认清单维护在内容仓库 AI/prompt.json；用户改过之后保留本机覆盖，不再被远端覆盖。
  useEffect(() => {
    let cancelled = false;
    void fetchPromptDefaults(promptUrl, locale).then(({ texts, fromFile }) => {
      if (cancelled) return;
      setPromptDefaults(texts);
      setPromptFromFile(fromFile);
      if (!hasSavedQuickPrompts()) {
        setPrompts(texts.map((text) => ({ id: uid(), text })));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [promptUrl, locale]);

  // 可选模型清单同样维护在内容仓库，插件只展示，不内置推荐。
  useEffect(() => {
    let cancelled = false;
    void fetchRecommendedModels(modelsUrl).then((list) => {
      if (!cancelled) setRecommended(list);
    });
    return () => {
      cancelled = true;
    };
  }, [modelsUrl]);

  const refresh = useCallback(async () => {
    try {
      const [list, active] = await Promise.all([fetchModels(baseUrl), fetchRunning(baseUrl)]);
      setModels(list);
      setRunning(active.map((item) => item.name));
      setOnline(true);
      setError('');
      setActiveModel((previous) =>
        previous && list.some((item) => item.name === previous) ? previous : preferredModel(list),
      );
      setSelected((previous) => previous.filter((name) => list.some((item) => item.name === name)));
    } catch (cause) {
      setOnline(false);
      setModels([]);
      setRunning([]);
      setError(describeError(cause, t));
    }
  }, [baseUrl, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (!abortRef.current) void refresh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, refresh]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      pullAbortRef.current?.abort();
    },
    [],
  );

  const actOnModels = useCallback(
    async (names: string[], action: 'start' | 'stop') => {
      const pending = names.filter((name) => !busy[name]);
      if (!pending.length) return;
      setBusy((previous) => {
        const next = { ...previous };
        pending.forEach((name) => {
          next[name] = true;
        });
        return next;
      });
      await Promise.all(
        pending.map(async (name) => {
          try {
            if (action === 'start') await startModel(baseUrl, name);
            else await stopModel(baseUrl, name);
          } catch (cause) {
            setError(describeError(cause, t));
          } finally {
            setBusy((previous) => {
              const next = { ...previous };
              delete next[name];
              return next;
            });
          }
        }),
      );
      await refresh();
    },
    [busy, baseUrl, refresh, t],
  );

  const toggleSelected = (name: string) => {
    setSelected((previous) =>
      previous.includes(name) ? previous.filter((item) => item !== name) : [...previous, name],
    );
  };

  const sendMessage = async (text?: string) => {
    const content = (text ?? input).trim();
    if (!content || streaming) return;
    if (!activeModel) {
      setError(t('ollama.chat.noModel'));
      return;
    }
    const history: ChatMessagePayload[] = messages
      .filter((message) => !message.error && message.content)
      .map((message) => ({ role: message.role, content: message.content }));
    const assistantId = uid();
    setMessages((previous) => [
      ...previous,
      { id: uid(), role: 'user', content },
      { id: assistantId, role: 'assistant', content: '', thinking: '' },
    ]);
    setInput('');
    setStreaming(true);
    setError('');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamChat(
        baseUrl,
        {
          model: activeModel,
          messages: [...history, { role: 'user', content }],
          system: t('ollama.chat.system'),
          // 只有声明 thinking 能力的模型才接受 think 参数，避免不支持的模型报 400。
          think:
            think &&
            (models.find((item) => item.name === activeModel)?.capabilities?.includes('thinking') ??
              false),
        },
        (chunk) => {
          if (chunk.error) throw new Error(chunk.error);
          const contentPart = chunk.message?.content ?? '';
          const thinkingPart = chunk.message?.thinking ?? chunk.thinking ?? '';
          setMessages((previous) =>
            previous.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    content: message.content + contentPart,
                    thinking: (message.thinking ?? '') + thinkingPart,
                  }
                : message,
            ),
          );
        },
        controller.signal,
      );
    } catch (cause) {
      if (controller.signal.aborted) {
        setMessages((previous) =>
          previous.map((message) =>
            message.id === assistantId && !message.content
              ? { ...message, content: t('ollama.chat.stopped') }
              : message,
          ),
        );
      } else {
        const text = describeError(cause, t);
        setMessages((previous) =>
          previous.map((message) =>
            message.id === assistantId ? { ...message, content: text, error: true } : message,
          ),
        );
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
      void refresh();
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
  };

  const commitPrompts = (next: QuickPrompt[]) => {
    setPrompts(next);
    saveQuickPrompts(next);
  };

  const saveDraft = () => {
    const text = draft.trim();
    if (!text) return;
    if (editingId) {
      commitPrompts(prompts.map((item) => (item.id === editingId ? { ...item, text } : item)));
    } else {
      commitPrompts([...prompts, { id: uid(), text }]);
    }
    setDraft('');
    setEditingId(null);
  };

  const startEditing = (item: QuickPrompt) => {
    setEditingId(item.id);
    setDraft(item.text);
    draftRef.current?.focus();
  };

  const chooseRecommended = (tag: string) => {
    setActiveModel(tag);
    setShowModels(false);
  };

  const startPull = async (tag: string) => {
    if (pulling) return;
    const controller = new AbortController();
    pullAbortRef.current = controller;
    setPulling(tag);
    setPullProgress(null);
    setPullError('');
    try {
      await pullModel(baseUrl, tag, (progress) => setPullProgress(progress), controller.signal);
      await refresh();
      setActiveModel(tag);
    } catch (cause) {
      if (!controller.signal.aborted) setPullError(describeError(cause, t));
    } finally {
      pullAbortRef.current = null;
      setPulling(null);
      setPullProgress(null);
    }
  };

  const selectedLabel = useMemo(() => `${t('ollama.model.selected')} ${selected.length}`, [selected.length, t]);
  const activeInfo = useMemo(
    () => models.find((item) => item.name === activeModel),
    [models, activeModel],
  );
  const smallModel = Boolean(activeInfo && parameterScale(activeInfo) > 0 && parameterScale(activeInfo) < 2);

  return (
    <div className="ollama-chat">
      <header className="ollama-chat__header">
        <div className="ollama-chat__brand">
          <span className="ollama-chat__logo">🤖</span>
          <div>
            <h2>{t('ollama.menu.title')}</h2>
            <p>{t('ollama.menu.desc')}</p>
          </div>
        </div>
        <div className="ollama-chat__server">
          <span className={`ollama-badge ${online ? 'is-online' : 'is-offline'}`}>
            <i /> {online ? t('ollama.online') : t('ollama.offline')}
          </span>
          <label>
            {t('ollama.server')}
            <input
              className="ollama-chat__url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              onBlur={() => void refresh()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void refresh();
                }
              }}
              spellCheck={false}
            />
          </label>
          <button type="button" className="ollama-btn" onClick={() => void refresh()}>
            ↻ {t('ollama.refresh')}
          </button>
        </div>
      </header>

      {error ? (
        <div className="ollama-chat__error">
          <span>⚠️ {error}</span>
          <button type="button" onClick={() => void refresh()}>
            {t('ollama.error.check')}
          </button>
        </div>
      ) : null}

      <div className="ollama-chat__layout">
        <aside className="ollama-chat__side">
          <section className="ollama-card ollama-models">
            <div className="ollama-card__head">
              <h3>{t('ollama.model.title')}</h3>
              <label className="ollama-check">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={(event) => setAutoRefresh(event.target.checked)}
                />
                {t('ollama.model.autoRefresh')}
              </label>
              <button
                type="button"
                className="ollama-btn ollama-btn--text"
                onClick={() => setShowModels(true)}
              >
                📋 {t('ollama.models.open')}
              </button>
            </div>

            <div className="ollama-models__batch">
              <span className="ollama-models__count">{selectedLabel}</span>
              <button
                type="button"
                className="ollama-btn ollama-btn--primary"
                disabled={!selected.length}
                onClick={() => void actOnModels(selected, 'start')}
              >
                ▶ {t('ollama.model.batchStart')}
              </button>
              <button
                type="button"
                className="ollama-btn"
                disabled={!selected.length}
                onClick={() => void actOnModels(selected, 'stop')}
              >
                ■ {t('ollama.model.batchStop')}
              </button>
              <button
                type="button"
                className="ollama-btn ollama-btn--text"
                onClick={() => setSelected(models.map((item) => item.name))}
              >
                {t('ollama.model.selectAll')}
              </button>
              <button
                type="button"
                className="ollama-btn ollama-btn--text"
                onClick={() => setSelected([])}
              >
                {t('ollama.model.clearSelection')}
              </button>
            </div>

            {!models.length ? (
              <div className="ollama-empty">
                {online ? t('ollama.model.empty') : t('ollama.error.connection')}
              </div>
            ) : (
              <div className="ollama-models__list">
                {models.map((item) => {
                  const isRunning = running.includes(item.name);
                  const isBusy = Boolean(busy[item.name]);
                  return (
                    <div
                      key={item.name}
                      className={`ollama-model ${isRunning ? 'is-running' : ''} ${
                        selected.includes(item.name) ? 'is-selected' : ''
                      }`}
                    >
                      <label className="ollama-model__check">
                        <input
                          type="checkbox"
                          checked={selected.includes(item.name)}
                          onChange={() => toggleSelected(item.name)}
                        />
                      </label>
                      <div className="ollama-model__info">
                        <div className="ollama-model__name">{item.name}</div>
                        <div className="ollama-model__meta">
                          {formatSize(item.size)}
                          {item.details?.parameter_size ? ` · ${item.details.parameter_size}` : ''}
                          {item.details?.quantization_level
                            ? ` · ${item.details.quantization_level}`
                            : ''}
                        </div>
                      </div>
                      <span className={`ollama-model__state ${isRunning ? 'is-on' : ''}`}>
                        {isRunning ? t('ollama.model.running') : t('ollama.model.stopped')}
                      </span>
                      <button
                        type="button"
                        className={`ollama-btn ${isRunning ? '' : 'ollama-btn--primary'}`}
                        disabled={isBusy}
                        onClick={() => void actOnModels([item.name], isRunning ? 'stop' : 'start')}
                      >
                        {isBusy ? '…' : isRunning ? t('ollama.model.stop') : t('ollama.model.start')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="ollama-card ollama-prompts">
            <div className="ollama-card__head">
              <h3>{t('ollama.prompts.title')}</h3>
              <button
                type="button"
                className="ollama-btn ollama-btn--text"
                onClick={() => {
                  clearQuickPrompts();
                  setPrompts(promptDefaults.map((text) => ({ id: uid(), text })));
                }}
              >
                {t('ollama.prompts.reset')}
              </button>
            </div>
            <p className="ollama-prompts__hint">
              {t('ollama.prompts.hint')}
              <span className="ollama-prompts__source">
                {promptFromFile
                  ? t('ollama.prompts.source')
                  : t('ollama.prompts.sourceBuiltin')}
              </span>
            </p>
            {!prompts.length ? <div className="ollama-empty">{t('ollama.prompts.empty')}</div> : null}
            <div className="ollama-prompts__list">
              {prompts.map((item) => (
                <div key={item.id} className="ollama-prompts__row">
                  <span title={item.text}>{item.text}</span>
                  <button type="button" onClick={() => startEditing(item)}>
                    {t('ollama.prompts.edit')}
                  </button>
                  <button
                    type="button"
                    className="is-danger"
                    onClick={() => commitPrompts(prompts.filter((p) => p.id !== item.id))}
                  >
                    {t('ollama.prompts.delete')}
                  </button>
                </div>
              ))}
            </div>
            <div className="ollama-prompts__form">
              <input
                ref={draftRef}
                value={draft}
                placeholder={t('ollama.prompts.placeholder')}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    saveDraft();
                  }
                }}
              />
              <button type="button" className="ollama-btn ollama-btn--primary" onClick={saveDraft}>
                {editingId ? t('ollama.prompts.save') : t('ollama.prompts.add')}
              </button>
              {editingId ? (
                <button
                  type="button"
                  className="ollama-btn ollama-btn--text"
                  onClick={() => {
                    setEditingId(null);
                    setDraft('');
                  }}
                >
                  {t('ollama.prompts.cancel')}
                </button>
              ) : null}
            </div>
          </section>
        </aside>

        <section className="ollama-card ollama-dialog">
          <div className="ollama-dialog__head">
            <div className="ollama-dialog__title">
              <span className="ollama-dialog__dot" />
              {t('ollama.chat.title')}
            </div>
            <div className="ollama-dialog__tools">
              <label className="ollama-select">
                {t('ollama.chat.model')}
                <select
                  value={activeModel}
                  onChange={(event) => setActiveModel(event.target.value)}
                  disabled={!models.length}
                >
                  {!models.length ? <option value="">-</option> : null}
                  {models.map((item) => (
                    <option key={item.name} value={item.name}>
                      {item.name}
                      {item.details?.parameter_size ? ` (${item.details.parameter_size})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ollama-check">
                <input
                  type="checkbox"
                  checked={think}
                  onChange={(event) => setThink(event.target.checked)}
                />
                {t('ollama.chat.thinkToggle')}
              </label>
              <button
                type="button"
                className="ollama-btn ollama-btn--text"
                onClick={() => setMessages([])}
                disabled={!messages.length}
              >
                {t('ollama.chat.clear')}
              </button>
            </div>
          </div>

          <div className="ollama-dialog__body" ref={scrollRef}>
            {!messages.length ? (
              <div className="ollama-dialog__welcome">
                <span>💬</span>
                <p>{t('ollama.chat.empty')}</p>
              </div>
            ) : (
              messages.map((message) => (
                <div key={message.id} className={`ollama-msg is-${message.role}`}>
                  <div className="ollama-msg__avatar">
                    {message.role === 'user' ? '🧑' : '🤖'}
                  </div>
                  <div className="ollama-msg__main">
                    <div className="ollama-msg__who">
                      {message.role === 'user' ? t('ollama.chat.you') : t('ollama.chat.ai')}
                      {message.role === 'assistant' && activeModel ? ` · ${activeModel}` : ''}
                    </div>
                    {message.thinking ? (
                      <details className="ollama-msg__thinking">
                        <summary>{t('ollama.chat.thinking')}</summary>
                        <pre>{message.thinking}</pre>
                      </details>
                    ) : null}
                    <div className={`ollama-msg__bubble ${message.error ? 'is-error' : ''}`}>
                      {message.content || (streaming && message.role === 'assistant' ? '▍' : '')}
                      {streaming && message.role === 'assistant' && message.content ? (
                        <span className="ollama-msg__cursor">▍</span>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="ollama-dialog__foot">
            {smallModel ? (
              <div className="ollama-dialog__notice">⚠️ {t('ollama.chat.smallModel')}</div>
            ) : null}
            {prompts.length ? (
              <div className="ollama-dialog__chips">
                {prompts.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="ollama-chip"
                    title={t('ollama.chat.quickHint')}
                    onClick={() => {
                      setInput(item.text);
                      inputRef.current?.focus();
                    }}
                  >
                    {item.text}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="ollama-dialog__input">
              <textarea
                ref={inputRef}
                value={input}
                placeholder={t('ollama.chat.placeholder')}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
              />
              {streaming ? (
                <button
                  type="button"
                  className="ollama-btn ollama-btn--stop"
                  onClick={stopGeneration}
                >
                  ■ {t('ollama.chat.stop')}
                </button>
              ) : (
                <button
                  type="button"
                  className="ollama-btn ollama-btn--primary"
                  disabled={!input.trim()}
                  onClick={() => void sendMessage()}
                >
                  ➤ {t('ollama.chat.send')}
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      {showModels ? (
        <div
          className="ollama-modal"
          onClick={() => {
            if (!pulling) setShowModels(false);
          }}
        >
          <div className="ollama-modal__panel" onClick={(event) => event.stopPropagation()}>
            <div className="ollama-modal__head">
              <div>
                <h3>{t('ollama.models.title')}</h3>
                <p>{t('ollama.models.hint')} · AI/models.json</p>
              </div>
              <button type="button" className="ollama-btn" onClick={() => setShowModels(false)}>
                ✕ {t('ollama.models.close')}
              </button>
            </div>
            {pullError ? <div className="ollama-chat__error">⚠️ {pullError}</div> : null}
            <div className="ollama-modal__list">
              {!recommended.length ? (
                <div className="ollama-empty">{t('ollama.models.emptyFile')}</div>
              ) : (
                recommended.map((item) => {
                  const installed = models.some((model) => model.name === item.tag);
                  const isPulling = pulling === item.tag;
                  const hasBytes =
                    Boolean(pullProgress?.total) && typeof pullProgress?.completed === 'number';
                  const percent = hasBytes
                    ? Math.min(
                        100,
                        Math.round(((pullProgress?.completed ?? 0) / (pullProgress?.total ?? 1)) * 100),
                      )
                    : null;
                  return (
                    <div
                      key={item.tag}
                      className={`ollama-modal__item ${installed ? 'is-installed' : ''}`}
                    >
                      <div className="ollama-modal__top">
                        <strong className="ollama-modal__tag">{item.tag}</strong>
                        <span className="ollama-modal__state">
                          {installed ? t('ollama.models.installed') : (item.size ?? '')}
                        </span>
                      </div>
                      <div className="ollama-modal__label">{localizedText(item.label, locale)}</div>
                      <div className="ollama-modal__meta">
                        {item.ram ? (
                          <span>
                            {t('ollama.models.ram')} {item.ram}
                          </span>
                        ) : null}
                        {item.langs?.length ? (
                          <span>
                            {t('ollama.models.langs')} {item.langs.map((code) => langLabel(code, t)).join(' / ')}
                          </span>
                        ) : null}
                        {item.caps?.map((cap) => <span key={cap}>{cap}</span>)}
                      </div>
                      <p className="ollama-modal__hint">{localizedText(item.hint, locale)}</p>
                      {isPulling ? (
                        <div className="ollama-modal__progress">
                          <div className="ollama-modal__progress-top">
                            <span>{stageLabel(pullProgress?.status, t)}</span>
                            <span>
                              {hasBytes
                                ? `${formatSize(pullProgress?.completed)} / ${formatSize(pullProgress?.total)} · ${percent}%`
                                : t('ollama.models.pulling')}
                            </span>
                          </div>
                          <div
                            className={`ollama-modal__progress-track ${percent === null ? 'is-indeterminate' : ''}`}
                          >
                            <div
                              className="ollama-modal__progress-fill"
                              style={{ width: `${percent ?? 15}%` }}
                            />
                          </div>
                        </div>
                      ) : null}
                      <div className="ollama-modal__actions">
                        {installed ? (
                          <button
                            type="button"
                            className="ollama-btn ollama-btn--primary"
                            onClick={() => chooseRecommended(item.tag)}
                          >
                            {t('ollama.models.choose')}
                          </button>
                        ) : isPulling ? (
                          <button
                            type="button"
                            className="ollama-btn ollama-btn--stop"
                            onClick={() => pullAbortRef.current?.abort()}
                          >
                            ■ {t('ollama.models.stopPull')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="ollama-btn"
                            disabled={Boolean(pulling)}
                            onClick={() => void startPull(item.tag)}
                          >
                            ⬇ {t('ollama.models.pull')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
