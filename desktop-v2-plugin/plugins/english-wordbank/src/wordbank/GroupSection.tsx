import type { ContentApi } from '../../../../shared/pluginTypes';
import type { Translate } from '../i18n';
import type { WordStatus } from '../progress';
import type { SpeechLang } from '../speech';
import type { WordItem } from '../types';
import { getGroupLabel } from './labels';
import { WordCard } from './WordCard';

export interface GroupSectionProps {
  groupName: string;
  items: WordItem[];
  wordKey: (item: WordItem) => string;
  stem: string;
  contentApi: ContentApi;
  t: Translate;
  collapsed: boolean;
  onToggle: (name: string) => void;
  speakingId: string | null;
  onSpeak: (text: string, lang: SpeechLang, id: string, audioUrl?: string) => void;
  getStatus: (item: WordItem) => WordStatus;
  onToggleStatus: (item: WordItem) => void;
  zhReadMode: 'zh' | 'yue';
}

export function GroupSection({
  groupName,
  items,
  wordKey,
  stem,
  contentApi,
  t,
  collapsed,
  onToggle,
  speakingId,
  onSpeak,
  getStatus,
  onToggleStatus,
  zhReadMode,
}: GroupSectionProps) {
  const label =
    groupName === '__ungrouped__'
      ? t('englishword.uncategorized')
      : getGroupLabel(t, groupName);

  return (
    <section style={{ margin: '0 22px 35px' }}>
      <div
        onClick={() => onToggle(groupName)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          borderBottom: '2px solid #dadada',
          paddingBottom: 11,
          marginBottom: collapsed ? 0 : 18,
          userSelect: 'none',
        }}
      >
        <h3 style={{ fontSize: 19, fontWeight: 682, color: '#383838', margin: 0 }}>
          {label}
          <span style={{ fontSize: 14, fontWeight: 410, color: '#888', marginLeft: 12 }}>
            ({items.length})
          </span>
        </h3>
        <span
          style={{
            fontSize: 18,
            color: '#777',
            transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
          }}
        >
          ▼
        </span>
      </div>

      {!collapsed && (
        <ul
          style={{
            listStyle: 'none',
            padding: 0,
            margin: 0,
            display: 'grid',
            gap: 22,
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          }}
        >
          {items.map((item, index) => (
            <WordCard
              key={`${wordKey(item)}#${index}`}
              item={item}
              cardId={`${groupName}-${index}`}
              stem={stem}
              contentApi={contentApi}
              t={t}
              speakingId={speakingId}
              onSpeak={onSpeak}
              status={getStatus(item)}
              onToggleStatus={() => onToggleStatus(item)}
              zhReadMode={zhReadMode}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
