// client/src/books/EnglishWord/hooks/useProgress.ts

import { useState, useCallback } from 'react'
import type { WordItem } from '../types'
import { storage, STORAGE_KEYS } from '../../../../utils/storage'
import {
    DEFAULT_COURSE,
    normalizeProgressMap,
    type LocalProgressMap,
    type WordStatus,
} from '../progressStorage'

// 类型 re-export：保留旧 import 路径，避免一次性改全部调用方
export type { LocalProgressEntry, LocalProgressMap, WordStatus } from '../progressStorage'
export { isWordStatus } from '../progressStorage'

// 离线模式：进度直接存当前用户 profile 目录下的 <id>.progress.json
async function loadProfileProgress(userId: string): Promise<LocalProgressMap> {
    const res = (await window.ipcRenderer.invoke('profile:load-progress', { id: userId })) as {
        ok?: boolean
        data?: LocalProgressMap
    }
    return res?.ok && res.data ? res.data : {}
}

async function saveProfileProgress(userId: string, progress: LocalProgressMap): Promise<void> {
    await window.ipcRenderer.invoke('profile:save-progress', { id: userId, progress })
}

interface UseProgressOptions {
    userId?: string
    isAuthenticated: boolean
    chapterName?: string
    /** 所属课程标识；不传默认 EnglishWord（保兼容） */
    course?: string
    /**
     * 自定义 key 派生函数；不传则用默认 `${group}|${en}`。
     * BasicEnglish300 这类没有 group 字段但需要把章节纳入 key 的课程可定制。
     */
    getKey?: (item: WordItem) => string
}

export function useProgress({
    userId,
    isAuthenticated,
    chapterName,
    course = DEFAULT_COURSE,
    getKey: customGetKey,
}: UseProgressOptions) {
    const [localProgress, setLocalProgress] = useState<LocalProgressMap>({})
    const [progressLoaded, setProgressLoaded] = useState(false)

    // 生成单词唯一 key（同一课程内 group|en 已足够；不同课程由 entry.course 区分）
    // 可被 customGetKey 覆盖：例如 BasicEnglish300 用 `chapter|en`
    const getWordKey = useCallback((item: WordItem) => {
        if (customGetKey) return customGetKey(item)
        const en = item.en || item.name || ''
        const group = item.group || ''
        return `${group}|${en}`
    }, [customGetKey])

    // 保存到本地存储
    const saveToLocal = useCallback((progress: LocalProgressMap) => {
        storage.set(STORAGE_KEYS.englishwordProgress, progress)
    }, [])

    // 加载进度：已登录以用户 JSON 为准；游客沿用 localStorage。
    // 兼容旧格式（v1 字符串、v2 缺 zh 字段、坏值）—— normalizeProgressMap 负责。
    const loadFromLocal = useCallback(async () => {
        const raw = storage.get<unknown>(STORAGE_KEYS.englishwordProgress)
        const { map, changed } = normalizeProgressMap(raw)

        if (isAuthenticated && userId) {
            try {
                const profileMap = await loadProfileProgress(userId)
                if (Object.keys(profileMap).length > 0) {
                    setLocalProgress(profileMap)
                    saveToLocal(profileMap)
                    setProgressLoaded(true)
                    return
                }
                // 用户 JSON 为空但本地有缓存：首次登录时把缓存写进用户档案
                if (Object.keys(map).length > 0) {
                    await saveProfileProgress(userId, map)
                }
            } catch (e) {
                console.error('读取本地进度失败:', e)
            }
        }

        setLocalProgress(map)
        setProgressLoaded(true)
        if (changed) saveToLocal(map)
    }, [isAuthenticated, userId, saveToLocal])

    // 切换单词状态（仅本地）
    const toggleWordStatus = useCallback((item: WordItem) => {
        const key = getWordKey(item)
        setLocalProgress(prev => {
            const current = prev[key]?.status || 'pending'
            let next: WordStatus
            if (current === 'pending') {
                next = 'learning'
            } else if (current === 'learning') {
                next = 'pending'
            } else {
                return prev // mastered 不可点击
            }
            const updated: LocalProgressMap = {
                ...prev,
                [key]: {
                    status: next,
                    chapter: chapterName || prev[key]?.chapter || '',
                    zh: item.name || prev[key]?.zh || '',
                    course: prev[key]?.course || course,
                },
            }
            saveToLocal(updated)
            if (isAuthenticated && userId) void saveProfileProgress(userId, updated)
            return updated
        })
    }, [getWordKey, saveToLocal, chapterName, course, isAuthenticated, userId])

    // 直接设置单词状态（用于测验上传结果）
    const setWordStatus = useCallback((item: WordItem, status: WordStatus) => {
        const key = getWordKey(item)
        setLocalProgress(prev => {
            const updated: LocalProgressMap = {
                ...prev,
                [key]: {
                    status,
                    chapter: chapterName || prev[key]?.chapter || '',
                    zh: item.name || prev[key]?.zh || '',
                    course: prev[key]?.course || course,
                },
            }
            saveToLocal(updated)
            if (isAuthenticated && userId) void saveProfileProgress(userId, updated)
            return updated
        })
    }, [getWordKey, saveToLocal, chapterName, course, isAuthenticated, userId])

    // 获取单词状态
    // 注意：localProgress 表是全课程的合集，这里按 course 过滤后取值
    const getWordStatus = useCallback((item: WordItem): WordStatus => {
        if (!progressLoaded) return 'pending'
        const key = getWordKey(item)
        const entry = localProgress[key]
        if (entry && entry.course && entry.course !== course) {
            return 'pending' // 不属于当前课程的记录，视为未学
        }
        return entry?.status || 'pending'
    }, [progressLoaded, localProgress, getWordKey, course])

    return {
        localProgress,
        progressLoaded,
        loadFromLocal,
        toggleWordStatus,
        setWordStatus,
        getWordStatus,
    }
}
