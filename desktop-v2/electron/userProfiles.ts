import { ipcMain } from 'electron';
import {
  createProfile,
  ensureBuiltInRoot,
  listProfiles,
  loadProfileProgress,
  loginWithProfile,
  logoutProfile,
  restoreProfileSession,
  saveProfileProgress,
} from './profileStore';

export function registerUserProfileIpc(): void {
  ensureBuiltInRoot();

  ipcMain.handle('profile:login', async (_event, payload) => loginWithProfile(payload));

  ipcMain.handle('profile:restore-session', async (_event, payload) =>
    restoreProfileSession(payload),
  );

  ipcMain.handle('profile:logout', async () => logoutProfile());

  ipcMain.handle('profile:list', async (_event, payload) =>
    listProfiles(payload as Record<string, unknown>),
  );

  ipcMain.handle('profile:create', async (_event, payload) =>
    createProfile(payload as Record<string, unknown>),
  );

  ipcMain.handle('profile:load-progress', async (_event, payload) =>
    loadProfileProgress((payload ?? {}) as { id?: string }),
  );

  ipcMain.handle('profile:save-progress', async (_event, payload) =>
    saveProfileProgress((payload ?? {}) as { id?: string; progress?: unknown }),
  );
}
