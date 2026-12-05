// desktop/src/pages/admin/PhoneAdmin/index.tsx
//
// 手机文件传输统一管理（admin）：
//   🔗 连接     —— 二维码 / 网址 / 多 IP 选择（手机端在这里传照片和文件）
//   📁 档案传输 —— 收到的文件列表、保存目录（面板本体在 PhoneFilesPanel）
// 实时影像与 OCR 已从界面移除，主进程 relay 仍负责接收手机文件。

import { useLocale } from '../../../store/LocaleContext';
import CameraPanel from './components/CameraPanel';
import PhoneFilesPanel from './components/PhoneFilesPanel';

export function PhoneAdmin() {
  const { t } = useLocale();
  return (
    <CameraPanel
      filesTab={{
        label: `📁 ${t('Phone.tabFiles')}`,
        children: <PhoneFilesPanel />,
      }}
    />
  );
}

PhoneAdmin.displayName = 'PhoneAdmin';
