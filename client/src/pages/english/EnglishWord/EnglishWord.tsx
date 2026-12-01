// client/src/pages/english/EnglishWord/EnglishWord.tsx

import { useEffect, useState } from 'react'
import type { IndexData, WordItem } from './types'
import { getCourseBaseUrl } from '../../../utils/coursePath'
import { useLocale } from '../../../store/LocaleContext'
import { useAuth } from '../../../store/AuthContext'
import { useSpeech } from './hooks/useSpeech'
import { useProgress } from './hooks/useProgress'
import { buildEnglishWordSlugs } from '../../../utils/voiceAssets'
import { getGradeLabel } from './utils/labels'
import GradeSelector from './components/GradeSelector'
import ProgressButtons from './components/ProgressButtons'
import GroupSection from './components/GroupSection'
import QuizModal from './components/QuizModal'
import StatusFilter, { type StatusFilterValue } from './components/StatusFilter'

const COURSE_ID = 'EnglishWord'

interface EnglishWordProps {
    onExit?: () => void
}

export default function EnglishWord(_props: EnglishWordProps) {
    const { locale, t } = useLocale()
    const { user, token, isAuthenticated } = useAuth()
    const { speakingId, speak } = useSpeech()

    const [indexData, setIndexData] = useState<IndexData | null>(null)
    const [currentChapter, setCurrentChapter] = useState<string | null>(null)
    const [words, setWords] = useState<WordItem[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
    const [quizOpen, setQuizOpen] = useState(false)
    const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all')
    /** 中文读音：普通话 / 粤语（影响点中文词、中文例句的朗读） */
    const [zhReadMode, setZhReadMode] = useState<'zh' | 'yue'>('zh')

    // 当前章节名（用于进度 API）
    const currentChapterName = indexData?.chapters.find(
        c => c.contentLink === currentChapter
    )?.name

    const {
        progressLoaded,
        syncing,
        downloadProgress,
        uploadProgress,
        toggleWordStatus,
        getWordStatus,
        setWordStatus,
        loadFromLocal,
    } = useProgress({
        userId: user?.id,
        token,
        isAuthenticated,
        chapterName: currentChapterName,
    })

    // 挂载时读取本地缓存，避免每次进入页面都要重新下载
    useEffect(() => {
        loadFromLocal()
    }, [loadFromLocal])

    function loadChapter(contentLink: string) {
        setLoading(true)
        setError(null)
        setCurrentChapter(contentLink)
        setCollapsedGroups(new Set())

        const baseUrl = getCourseBaseUrl(COURSE_ID)

        fetch(`${baseUrl}/${contentLink}`)
            .then(res => {
                if (!res.ok) throw new Error(`Failed to load ${contentLink}`)
                return res.json()
            })
            .then((data: WordItem[]) => {
                // 预生成音频 slug：按文件顺序算，与 VoiceAdmin 生成时的去重规则一致
                const stem = contentLink.replace(/\.json$/i, '')
                const slugs = buildEnglishWordSlugs(data, stem)
                data.forEach((w, i) => {
                    if (slugs[i]) w.audioSlug = slugs[i]
                })
                setWords(data)
            })
            .catch(err => setError(err.message))
            .finally(() => setLoading(false))
    }

    useEffect(() => {
        const baseUrl = getCourseBaseUrl(COURSE_ID)

        fetch(`${baseUrl}/data.json`)
            .then(res => {
                if (!res.ok) throw new Error('Failed to load index')
                return res.json()
            })
            .then((data: IndexData) => {
                setIndexData(data)
                if (data.chapters?.length > 0) {
                    loadChapter(data.chapters[0].contentLink)
                }
            })
            .catch(err => setError(err.message))
            .finally(() => setLoading(false))
    }, [])

    if (loading && !indexData) return <div>{t('englishword.loading')}</div>
    if (error) return <div>{t('englishword.error')}: {error}</div>
    if (!indexData) return <div>{t('englishword.noData')}</div>

    const currentChapterInfo = indexData.chapters.find(
        c => c.contentLink === currentChapter
    )

    // 状态筛选计数（全部 / 待学习 / 学习中 / 已掌握）
    const statusCounts: Record<StatusFilterValue, number> = {
        all: words.length,
        pending: 0,
        learning: 0,
        mastered: 0,
    }
    words.forEach(item => {
        statusCounts[getWordStatus(item)] += 1
    })

    // 按状态筛选后的单词
    const visibleWords = statusFilter === 'all'
        ? words
        : words.filter(item => getWordStatus(item) === statusFilter)

    // 按 group 分组（基于筛选结果）
    const groupedWords: Record<string, WordItem[]> = {}
    const ungrouped: WordItem[] = []

    visibleWords.forEach(item => {
        if (item.group) {
            if (!groupedWords[item.group]) {
                groupedWords[item.group] = []
            }
            groupedWords[item.group].push(item)
        } else {
            ungrouped.push(item)
        }
    })

    const groupKeys = Object.keys(groupedWords)

    const allGroupNames = [
        ...groupKeys,
        ...(ungrouped.length > 0 ? ['__ungrouped__'] : []),
    ]

    const toggleGroup = (name: string) => {
        setCollapsedGroups(prev => {
            const next = new Set(prev)
            if (next.has(name)) {
                next.delete(name)
            } else {
                next.add(name)
            }
            return next
        })
    }

    const expandAll = () => setCollapsedGroups(new Set())
    const collapseAll = () => setCollapsedGroups(new Set(allGroupNames))

    // 当前章节的音频子目录名（contentLink 去掉 .json），供预生成音频路径拼接
    const chapterStem = (currentChapter || '').replace(/\.json$/i, '')

    // 只取 learning 状态的单词给教学组件
    const learningWords = words.filter(w => getWordStatus(w) === 'learning')

    // ActionBar 按钮样式
    const actionButtonStyle = {
        padding: '6px 14px',
        fontSize: 13,
        borderRadius: 99,
        border: '1px solid #d0d0d0',
        background: '#fff',
        color: '#333',
        cursor: 'pointer',
        transition: 'all 0.2s ease',
    }

    return (
        <div>
            {/* 单词卡一行 4 张。原来用 auto-fill + minmax(272px)，列数由宽度算，
                多数屏上只排得下 3 列；改成固定列数，宽屏稳定 4 列，窄了再递减。
                放这里渲染一次就够了 —— 每个分组都带一份是重复劳动。 */}
            <style>{`
                .word-grid {
                    list-style: none;
                    padding: 0;
                    margin: 0;
                    display: grid;
                    gap: 22px;
                    grid-template-columns: repeat(4, minmax(0, 1fr));
                }
                @media (max-width: 1100px) {
                    .word-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
                }
                @media (max-width: 820px) {
                    .word-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
                }
                @media (max-width: 560px) {
                    .word-grid { grid-template-columns: 1fr; }
                }
            `}</style>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {/* 返回书籍统一放在头部最右（固定不随页面滚动），这里不再重复放一个 */}
                <ProgressButtons
                    isAuthenticated={isAuthenticated}
                    progressLoaded={progressLoaded}
                    syncing={syncing}
                    onDownload={downloadProgress}
                    onUpload={uploadProgress}
                />
            </div>

            <GradeSelector
                chapters={indexData.chapters}
                currentChapter={currentChapter}
                onSelect={loadChapter}
            />

            {currentChapterInfo && (
                <h2 style={{
                    margin: '0 22px 26px',
                    fontSize: 21,
                    fontWeight: 605,
                }}>
                    {locale === 'zh'
                        ? getGradeLabel(t, currentChapterInfo.name)
                        : (currentChapterInfo.en || getGradeLabel(t, currentChapterInfo.name))}
                </h2>
            )}

            {loading && <div style={{ padding: '16px 24px' }}>{t('englishword.loadingWords')}</div>}
            {!loading && words.length === 0 && <div style={{ padding: '16px 24px' }}>{t('englishword.noWords')}</div>}

            {!loading && words.length > 0 && (
                <>
                    <div style={{ display: 'flex', gap: 8, margin: '8px 0 12px', flexWrap: 'wrap' }}>
                        <button onClick={expandAll} style={actionButtonStyle}>
                            {t('englishword.expandAll') || '展开全部'}
                        </button>
                        <button onClick={collapseAll} style={actionButtonStyle}>
                            {t('englishword.collapseAll') || '折叠全部'}
                        </button>
                        <button
                            onClick={() => {
                                if (learningWords.length >= 10) {
                                    setQuizOpen(true)
                                } else {
                                    alert(t('englishword.quizNotEnough') || '学习中的单词不足 10 个，无法测验')
                                }
                            }}
                            style={{
                                ...actionButtonStyle,
                                opacity: learningWords.length >= 10 ? 1 : 0.5,
                                cursor: learningWords.length >= 10 ? 'pointer' : 'not-allowed',
                            }}
                        >
                            {t('englishword.quizButton') || '测验'}
                        </button>
                        {/* 中文读音切换：普通话 / 粤语（粤语优先播 _yue.mp3，未生成回退 TTS） */}
                        <button
                            onClick={() => setZhReadMode(m => (m === 'zh' ? 'yue' : 'zh'))}
                            style={{
                                ...actionButtonStyle,
                                ...(zhReadMode === 'yue'
                                    ? { background: '#f9f0ff', borderColor: '#d3adf9', color: '#722ed1' }
                                    : {}),
                            }}
                            title={t('englishword.zhReadTip')}
                        >
                            🎙 {zhReadMode === 'yue' ? t('englishword.zhReadYue') : t('englishword.zhReadNormal')}
                        </button>
                    </div>

                    <div style={{ margin: '0 0 18px' }}>
                        <StatusFilter
                            value={statusFilter}
                            counts={statusCounts}
                            onChange={setStatusFilter}
                        />
                    </div>
                </>
            )}

            {!loading && words.length > 0 && visibleWords.length === 0 && (
                <div style={{ padding: '16px 24px', color: '#888' }}>
                    {t('englishword.filterNoMatch') || '没有符合筛选条件的单词'}
                </div>
            )}

            {groupKeys.map(groupName =>
                <GroupSection
                    key={groupName}
                    groupName={groupName}
                    items={groupedWords[groupName]}
                    prefix="group"
                    collapsed={collapsedGroups.has(groupName)}
                    onToggle={toggleGroup}
                    stem={chapterStem}
                    speakingId={speakingId}
                    onSpeak={speak}
                    progressLoaded={progressLoaded}
                    getWordStatus={getWordStatus}
                    onToggleWordStatus={toggleWordStatus}
                    zhReadMode={zhReadMode}
                />
            )}

            {ungrouped.length > 0 && (
                <GroupSection
                    groupName="__ungrouped__"
                    items={ungrouped}
                    prefix="ungrouped"
                    collapsed={collapsedGroups.has('__ungrouped__')}
                    onToggle={toggleGroup}
                    stem={chapterStem}
                    speakingId={speakingId}
                    onSpeak={speak}
                    progressLoaded={progressLoaded}
                    getWordStatus={getWordStatus}
                    onToggleWordStatus={toggleWordStatus}
                    zhReadMode={zhReadMode}
                />
            )}

            <QuizModal
                words={words}
                stem={chapterStem}
                getWordStatus={getWordStatus}
                setWordStatus={setWordStatus}
                open={quizOpen}
                onClose={() => setQuizOpen(false)}
            />
        </div>
    )
}