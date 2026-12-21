// 极简界面：服务地址 + 一段文字 + 生成按钮 + 结果图片。
// 没有模式切换、没有工作流、没有参数、没有模型清单。

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Translate } from './i18n';
import {
  checkServer,
  DEFAULT_BASE_URL,
  generateImage,
  SimpleError,
  type GeneratedImage,
} from './simpleApi';
import './SimpleImagePage.css';

export interface SimpleImagePageProps {
  t: Translate;
}

const BASE_URL_KEY = 'openedu-image-gen-lite.base-url.v1';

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
  if (error instanceof SimpleError) {
    const message = t(`simple.error.${error.code}`);
    return error.code === 'http' && error.message ? `${message} · ${error.message}` : message;
  }
  return t('simple.error.http');
}

function hintFor(error: unknown, t: Translate): string {
  if (!(error instanceof SimpleError)) return '';
  if (error.code === 'connection') return t('simple.error.start');
  if (error.code === 'http' && error.message.includes('403')) return t('simple.error.cors');
  return '';
}

export function SimpleImagePage({ t }: SimpleImagePageProps) {
  const [baseUrl, setBaseUrl] = useState(() => readSetting(BASE_URL_KEY, DEFAULT_BASE_URL));
  const [checking, setChecking] = useState(false);
  const [online, setOnline] = useState(false);
  const [modelCount, setModelCount] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<GeneratedImage | null>(null);
  const [error, setError] = useState('');
  const [errorHint, setErrorHint] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => writeSetting(BASE_URL_KEY, baseUrl), [baseUrl]);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const models = await checkServer(baseUrl);
      setOnline(true);
      setModelCount(models.length);
      setError('');
      setErrorHint('');
    } catch (err) {
      setOnline(false);
      setModelCount(0);
      setError(describeError(err, t));
      setErrorHint(hintFor(err, t));
    } finally {
      setChecking(false);
    }
  }, [baseUrl, t]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - started), 200);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const handleGenerate = async () => {
    if (busy) return;
    setError('');
    setErrorHint('');
    if (!prompt.trim()) {
      setError(t('simple.error.prompt'));
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setElapsed(0);
    try {
      const image = await generateImage(baseUrl, prompt.trim(), controller.signal);
      if (!controller.signal.aborted) setResult(image);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(describeError(err, t));
        setErrorHint(hintFor(err, t));
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const anchor = document.createElement('a');
    anchor.href = result.dataUrl;
    anchor.download = `openedu-image.${result.format}`;
    anchor.click();
  };

  const seconds = (elapsed / 1000).toFixed(1);

  return (
    <div className="simple-image">
      <header className="si-head">
        <div className="si-head__brand">
          <span className="si-head__logo">🎨</span>
          <div>
            <h2>{t('simple.title')}</h2>
            <p>{t('simple.hint')}</p>
          </div>
        </div>
        <div className="si-head__server">
          <label>
            <span>{t('simple.server')}</span>
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} aria-label={t('simple.server')} />
          </label>
          <button type="button" className="si-btn si-btn--ghost" onClick={() => void check()} disabled={checking}>
            {t('simple.test')}
          </button>
          <span className={`si-status ${online ? 'si-status--on' : 'si-status--off'}`}>
            {checking ? t('simple.checking') : online ? `${t('simple.online')}${modelCount ? ` · ${modelCount} ${t('simple.models')}` : ''}` : t('simple.offline')}
          </span>
        </div>
      </header>

      <div className="si-body">
        <section className="si-card">
          <textarea
            className="si-textarea"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t('simple.placeholder')}
            rows={4}
          />
          <div className="si-actions">
            {busy ? (
              <button type="button" className="si-btn si-btn--stop" onClick={() => abortRef.current?.abort()}>
                {t('simple.stop')}
              </button>
            ) : (
              <button type="button" className="si-btn si-btn--primary" onClick={() => void handleGenerate()}>
                {t('simple.generate')}
              </button>
            )}
            {busy && <span className="si-chip">{t('simple.generating')} · {seconds}s</span>}
            {!busy && result && <span className="si-chip">{t('simple.done')} · {t('simple.elapsed')} {seconds}s</span>}
          </div>
          {error && (
            <div className="si-error">
              <span>{error}</span>
              {errorHint && <small>{errorHint}</small>}
            </div>
          )}
        </section>

        <section className="si-card si-result">
          {result ? (
            <>
              <img src={result.dataUrl} alt={prompt} />
              <button type="button" className="si-btn" onClick={handleDownload}>{t('simple.download')}</button>
            </>
          ) : (
            <div className="si-result__empty">
              <span>🎨</span>
              <p>{t('simple.empty')}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
