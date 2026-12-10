import { ipcMain } from 'electron';
import { loginWithProfile, logoutProfile, restoreProfileSession } from './profileStore';

export function registerUserProfileIpc(): void {
  ipcMain.handle('profile:login', async (_event, payload) => loginWithProfile(payload));

  ipcMain.handle('profile:restore-session', async (_event, payload) =>
    restoreProfileSession(payload),
  );

  ipcMain.handle('profile:logout', async () => logoutProfile());
}
