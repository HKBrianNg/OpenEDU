import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { PluginLocale } from '../../../../shared/pluginTypes';
import type { Translate } from '../i18n';
import { speakOnce } from '../speech';
import type { VocabularyWord } from '../types';

interface VocabularyListProps {
  words: VocabularyWord[];
  t: Translate;
  locale: PluginLocale;
  loading?: boolean;
  emptyText?: string;
}

const PAGE_SIZE = 120;

function smallButton(active = false): CSSProperties {
  return {
    padding: '5px 12px',
    borderRadius: 8,
    border: `1px solid ${active ? '#1677ff' : '#d9d9d9'}`,
    background: active ? '#e6f4ff' : '#fff',
    color: active ? '#1677ff' : '#555',
    fontSize: 13,
    cursor: 'pointer',
  };
}

function speakButton(): CSSProperties {
  return {
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    fontSize: 13,
    padding: '0 4px',
  };
}

export function VocabularyList({ words, t, locale, loading, emptyText }: VocabularyListProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'freq' | 'alpha'>('freq');
  const [glossedOnly, setGlossedOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const replaceCount = (key: string, value: number) => t(key).replace('{n}', String(value));

  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [query, sort, glossedOnly, words]);

  const allGlossed = words.length > 0 && words.every((word) => Boolean(word.zh));

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    let list = words;
    if (keyword) {
      list = list.filter(
        (word) =>
          word.w.toLowerCase().includes(keyword) ||
          (word.zh ? word.zh.toLowerCase().includes(keyword) : false),
      );
    }
    if (glossedOnly) list = list.filter((word) => Boolean(word.zh));
    return [...list].sort((a, b) =>
      sort === 'freq' ? (b.freq ?? 0) - (a.freq ?? 0) : a.w.localeCompare(b.w),
    );
  }, [words, query, glossedOnly, sort]);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 40, color: '#999', fontSize: 13 }}>
        {t('englishVideo.vocabLoading')}
      </div>
    );
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          gap: 10,
          flexWrap: 'wrap',
          alignItems: 'center',
          marginBottom: 14,
        }}
      >
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('englishVideo.vocabSearch')}
          style={{
            maxWidth: 260,
            flex: '1 1 200px',
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid #d9d9d9',
            fontSize: 13,
            boxSizing: 'border-box',
          }}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            onClick={() => setSort('freq')}
            style={smallButton(sort === 'freq')}
          >
            {t('englishVideo.vocabSortFreq')}
          </button>
          <button
            type="button"
            onClick={() => setSort('alpha')}
            style={smallButton(sort === 'alpha')}
          >
            {t('englishVideo.vocabSortAlpha')}
          </button>
        </div>
        {!allGlossed && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#555' }}>
            <input
              type="checkbox"
              checked={glossedOnly}
              onChange={(event) => setGlossedOnly(event.target.checked)}
            />
            {t('englishVideo.vocabGlossedOnly')}
          </label>
        )}
        <span style={{ fontSize: 13, color: '#999', marginLeft: 'auto' }}>
          {replaceCount('englishVideo.vocabCount', filtered.length)}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div
          style={{
            padding: 32,
            textAlign: 'center',
            color: '#999',
            background: '#fafbfc',
            borderRadius: 10,
            fontSize: 13,
          }}
        >
          {emptyText || t('englishVideo.vocabEmpty')}
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gap: 10 }}>
            {filtered.slice(0, limit).map((word) => {
              const episodeLabel =
                locale === 'zh-CN' && word.epZh ? word.epZh : word.epName;
              const example = word.ex ?? '';
              return (
                <div
                  key={word.w}
                  style={{
                    border: '1px solid #eee',
                    borderRadius: 10,
                    padding: '10px 14px',
                    background: '#fff',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'baseline',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: 17, fontWeight: 600, color: '#222' }}>{word.w}</span>
                    <button
                      type="button"
                      onClick={() => speakOnce(word.w, 'en-US')}
                      title={t('englishVideo.vocabSpeak')}
                      style={speakButton()}
                    >
                      🔊
                    </button>
                    <span style={{ color: word.zh ? '#333' : '#bbb', fontSize: 14 }}>
                      {word.zh || t('englishVideo.vocabNoGloss')}
                    </span>
                    <span style={{ marginLeft: 'auto', color: '#999', fontSize: 12 }}>
                      {replaceCount('englishVideo.vocabFreq', word.freq ?? 0)}
                    </span>
                  </div>

                  {example && (
                    <div style={{ marginTop: 6 }}>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                        <span style={{ color: '#555', fontSize: 13, flex: 1 }}>{example}</span>
                        <button
                          type="button"
                          onClick={() => speakOnce(example, 'en-US')}
                          title={t('englishVideo.vocabSpeak')}
                          style={speakButton()}
                        >
                          🔊
                        </button>
                      </div>
                      {word.exZh && (
                        <div style={{ color: '#999', fontSize: 12, marginTop: 2 }}>{word.exZh}</div>
                      )}
                      <div style={{ color: '#bbb', fontSize: 12, marginTop: 4 }}>
                        {t('englishVideo.vocabFrom')} #{word.epId ?? ''} {episodeLabel || ''}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {limit < filtered.length && (
            <div style={{ textAlign: 'center', marginTop: 16 }}>
              <button
                type="button"
                onClick={() => setLimit((value) => value + PAGE_SIZE)}
                style={smallButton()}
                title={replaceCount('englishVideo.vocabCount', filtered.length - limit)}
              >
                +{Math.min(PAGE_SIZE, filtered.length - limit)}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
