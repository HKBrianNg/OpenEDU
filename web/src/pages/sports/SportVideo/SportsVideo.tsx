// client/src/pages/sports/SportVideo/SportsVideo.tsx
//
// 体育短片：按项目分章的短视频。
// 数据走 coursePath（线上 CDN 或本地 public/data），支持 YouTube / WeChat 两份索引：
//   data.json          chapters[]，contentLink 形如 "Golf/GolfYouTube.json"
//   dataWeChat.json    chapters[]，contentLink 形如 "Golf/GolfWeChat.json"
// 项目内容文件就在 contentLink 指向的路径，不再额外套一层目录。
//
// YouTube 可站内 iframe 播放；WeChat 视频号不允许内嵌，观看页会给出原站外链。

import { useEffect, useState } from 'react';
import { Alert, Spin, Typography } from 'antd';
import { getCourseAssetUrl } from '../../../utils/coursePath';
import { useLocale } from '../../../store/LocaleContext';
import GradeSelector from '../../english/EnglishWord/components/GradeSelector';
import SportCard from './components/SportCard';
import SportWatch from './components/SportWatch';
import type { SportCategoryData, SportIndexData, SportItem } from './types';

const { Title, Text, Paragraph } = Typography;

const COURSE_ID = 'SportsVideo';

interface SportsVideoProps {
  /** 索引文件：data.json（YouTube）/ dataWeChat.json（微信视频号） */
  dataFile?: string;
  onExit?: () => void;
}

/** 读到 HTML 通常是 Vite/SPA fallback，说明文件不存在；给出比 JSON.parse 更清楚的错误 */
async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  const text = await res.text();
  const trimmed = text.trimStart();
  if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
    throw new Error(`请求返回 HTML（数据文件不存在）：${url}`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return JSON.parse(text);
}

/** 兼容新旧 contentLink：Golf/GolfYouTube.json 直接用；旧 Golf.json → Golf/Golf.json */
function chapterAssetUrl(contentLink: string): string {
  const rel = contentLink.replace(/^\/+/, '').replace(/\.json$/i, '');
  const parts = rel.split('/').filter(Boolean);
  const relPath = parts.length > 1
    ? parts.map(encodeURIComponent).join('/')
    : `${encodeURIComponent(parts[0] || '')}/${encodeURIComponent(parts[0] || '')}`;
  return getCourseAssetUrl(COURSE_ID, `${relPath}.json`);
}

export default function SportsVideo({ dataFile = 'data.json' }: SportsVideoProps) {
  const { locale, t } = useLocale();

  const [indexData, setIndexData] = useState<SportIndexData | null>(null);
  const [category, setCategory] = useState<SportCategoryData | null>(null);
  const [currentChapter, setCurrentChapter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** 非空时进入站内观看页 */
  const [watchItem, setWatchItem] = useState<SportItem | null>(null);

  // 加载项目索引
  useEffect(() => {
    let cancelled = false;
    fetchJson(getCourseAssetUrl(COURSE_ID, dataFile))
      .then((payload) => {
        if (cancelled) return;
        const data = payload as SportIndexData;
        setIndexData(data);
        if (data.chapters?.length > 0) {
          setCurrentChapter(data.chapters[0].contentLink);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataFile]);

  // 切换项目 → 按 contentLink 指向的路径拉项目内容
  useEffect(() => {
    if (!currentChapter) return;
    let cancelled = false;
    const url = chapterAssetUrl(currentChapter);
    setLoading(true);
    setError(null);

    fetchJson(url)
      .then((payload) => {
        if (cancelled) return;
        setCategory(payload as SportCategoryData);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(`${url} | ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentChapter]);

  if (error) {
    return (
      <div
        style={{ height: '100%', overflowY: 'auto', padding: 24, boxSizing: 'border-box' }}
      >
        <Alert type="error" message={t('sportsVideo.error') + error} />
      </div>
    );
  }

  // 当前集在列表里的位置 —— 用来显示「3 / 11」并给上一集/下一集
  const list = category?.items || [];
  const watchIndex = watchItem ? list.findIndex((it) => it.id === watchItem.id) : -1;

  if (watchItem) {
    return (
      <div
        style={{
          height: '100%',
          overflowY: 'auto',
          padding: 20,
          maxWidth: 1000,
          margin: '0 auto',
          boxSizing: 'border-box',
        }}
      >
        <SportWatch
          item={watchItem}
          index={watchIndex >= 0 ? watchIndex + 1 : undefined}
          total={list.length || undefined}
          onPrev={watchIndex > 0 ? () => setWatchItem(list[watchIndex - 1]) : undefined}
          onNext={
            watchIndex >= 0 && watchIndex < list.length - 1
              ? () => setWatchItem(list[watchIndex + 1])
              : undefined
          }
          onBack={() => setWatchItem(null)}
        />
      </div>
    );
  }

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        padding: '20px 24px',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ flexShrink: 0, maxWidth: 1000, width: '100%', margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <Title level={2} style={{ marginBottom: 4 }}>
            {indexData?.title || t('sportsVideo.title')}
          </Title>
          <Text type="secondary" style={{ fontSize: 15 }}>
            {indexData?.titleEn}
          </Text>
        </div>

        {/* 七个项目就是七个「年级」，选择器是通用的，直接复用 */}
        {indexData && (
          <GradeSelector
            chapters={indexData.chapters}
            currentChapter={currentChapter}
            onSelect={(link) => {
              setLoading(true);
              setError(null);
              setCurrentChapter(link);
            }}
          />
        )}

        {loading && (
          <div style={{ textAlign: 'center', padding: 48 }}>
            <Spin />
            <div style={{ marginTop: 12, color: '#999' }}>{t('sportsVideo.loading')}</div>
          </div>
        )}

        {!loading && category && (
          <div style={{ marginBottom: 18 }}>
            <Title level={3} style={{ marginBottom: 4 }}>
              {locale === 'zh' ? category.title : category.titleEn || category.title}
            </Title>
            <Paragraph style={{ color: '#666', marginBottom: 0, fontSize: 14 }}>
              {locale === 'zh'
                ? category.description
                : category.descriptionEn || category.description}
            </Paragraph>
          </div>
        )}
      </div>

      {!loading && category && (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            maxWidth: 1000,
            width: '100%',
            margin: '0 auto',
            paddingRight: 8,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: 16,
              paddingBottom: 40,
            }}
          >
            {(category.items || []).map((item) => (
              <SportCard key={item.id} item={item} onWatch={setWatchItem} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
