import type { EventItem } from './types';
import { storage, STORAGE_KEYS } from '../../../utils/storage';
import { getCourseBaseUrl } from '../../../utils/coursePath';

// 兼容旧引用：日历事件仍以 STORAGE_KEY 名义导出，实际指向集中注册的 key
export const STORAGE_KEY = STORAGE_KEYS.calendarEvents;

// ---- 本地存储（游客模式 / 加载失败兜底） ----
export const localStore = {
  load: (): EventItem[] => {
    return storage.get<EventItem[]>(STORAGE_KEY) ?? [];
  },
  save: (events: EventItem[]) => {
    storage.set(STORAGE_KEY, events);
  },
  clear: () => {
    storage.remove(STORAGE_KEY);
  },
};

const genLocalId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function currentUserId(): string | null {
  const saved = storage.get<{ id?: string }>(STORAGE_KEYS.user);
  return saved?.id || null;
}

async function readUserEvents(): Promise<EventItem[]> {
  const id = currentUserId();
  if (!id) return localStore.load();
  const res = (await window.ipcRenderer.invoke('profile:load-calendar', { id })) as {
    ok?: boolean;
    code?: string;
    data?: EventItem[];
  };
  if (!res?.ok) throw new Error(res?.code || 'loadFailed');
  return res.data ?? [];
}

async function writeUserEvents(events: EventItem[]): Promise<void> {
  const id = currentUserId();
  if (!id) {
    localStore.save(events);
    return;
  }
  const res = (await window.ipcRenderer.invoke('profile:save-calendar', {
    id,
    events,
  })) as { ok?: boolean; code?: string };
  if (!res?.ok) throw new Error(res?.code || 'saveFailed');
}

// 游客 → 登录的日程迁移：把本地游客日程搬到当前用户 JSON，成功后清空本地。
// 只由 AuthContext.login 调用（唯一迁移入口，避免多处触发重复创建）
export async function migrateGuestEvents(): Promise<void> {
  const localEvents = localStore.load();
  if (localEvents.length === 0 || !currentUserId()) return;
  try {
    const existing = await readUserEvents();
    const migrated = localEvents.map(({ id: _localId, ...rest }) => ({
      ...rest,
      id: genLocalId(),
    })) as EventItem[];
    await writeUserEvents([...existing, ...migrated]);
    localStore.clear();
  } catch (e) {
    console.warn('游客日程迁移失败，保留本地数据', e);
  }
}

// ---- 离线模式：用户日程读写 profile 目录下的 <id>.calendar.json ----
export const eventApi = {
  list: async (params?: { startDate?: string; endDate?: string }): Promise<EventItem[]> => {
    let events = await readUserEvents();
    if (params?.startDate) events = events.filter((e) => e.date >= params.startDate!);
    if (params?.endDate) events = events.filter((e) => e.date <= params.endDate!);
    return events;
  },

  create: async (event: Omit<EventItem, 'id'>): Promise<EventItem> => {
    const created: EventItem = { ...event, id: genLocalId() };
    const events = await readUserEvents();
    await writeUserEvents([...events, created]);
    return created;
  },

  update: async (id: string, event: Partial<Omit<EventItem, 'id'>>): Promise<EventItem> => {
    const events = await readUserEvents();
    const index = events.findIndex((e) => e.id === id);
    if (index < 0) throw new Error('eventNotFound');
    const updated: EventItem = { ...events[index], ...event, id };
    const next = [...events];
    next[index] = updated;
    await writeUserEvents(next);
    return updated;
  },

  remove: async (id: string): Promise<{ id: string }> => {
    const events = await readUserEvents();
    await writeUserEvents(events.filter((e) => e.id !== id));
    return { id };
  },
};

export const loadTemplates = async () => {
  const res = await fetch(`${getCourseBaseUrl('CalendarTemplate')}/CalendarTemplate.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
