// 系统配置 IPC：读取/修改内容仓库与用户档案目录，以及选目录对话框。

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dialog, ipcMain } from 'electron';
import { getSystemConfigView, setSystemConfig } from './systemConfig';

const mainDir = path.dirname(fileURLToPath(import.meta.url));
// mainDir 是 desktop-v2/electron（源码）或 desktop-v2/dist-electron（打包产物）；
// 内容仓库 img-library 与 OpenEDU 同级，所以都要往上三级。
const defaultContentRoot = path.resolve(mainDir, '../../../img-library/openEDU');

function asPatch(payload: unknown): { contentRoot?: string; profileLocation?: string } {
  const body =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  const patch: { contentRoot?: string; profileLocation?: string } = {};
  for (const key of ['contentRoot', 'profileLocation'] as const) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'string') throw new Error(`invalid ${key}`);
    patch[key] = body[key] as string;
  }
  return patch;
}

export function registerSystemConfigIpc(): void {
  ipcMain.handle('system-config:get', async () => getSystemConfigView(defaultContentRoot));

  ipcMain.handle('system-config:set', async (_event, payload: unknown) => {
    setSystemConfig(asPatch(payload));
    return getSystemConfigView(defaultContentRoot);
  });

  ipcMain.handle('system-config:pick-directory', async () => {
    const result = await dialog.showOpenDialog({
      title: 'OpenEDU',
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
}

export { defaultContentRoot };
