import { app, BrowserWindow, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerUserProfileIpc } from './userProfiles';
import { registerDataAdminIpc } from './dataAdminIpc';
import { registerSystemConfigIpc } from './systemConfigIpc';

const mainDir = path.dirname(fileURLToPath(import.meta.url));

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 620,
    title: 'OpenEDU V2',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(mainDir, 'preload.mjs'),
    },
  });

  // 安装包等外部链接一律交给系统浏览器（OneDrive 分享页需要浏览器下载/登入）。
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(mainDir, '../dist/index.html'));
  }
}

void app.whenReady().then(() => {
  registerSystemConfigIpc();
  registerUserProfileIpc();
  registerDataAdminIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
