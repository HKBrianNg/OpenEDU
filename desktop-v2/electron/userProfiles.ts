import { ipcMain } from 'electron';
import {
  createProfile,
  ensureBuiltInRoot,
  listProfiles,
  loginWithProfile,
  logoutProfile,
  restoreProfileSession,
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
}
