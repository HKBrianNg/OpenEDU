// desktop/src/pages/admin/PhoneAdmin/components/CameraPanel.tsx
//
// 手机文件传输入口（admin）：
//   🔗 连接     —— 二维码 / 网址 / 多 IP 选择（手机端在这里传照片和文件）
//   📁 档案传输 —— 收到的文件列表、保存目录（面板本体由 PhoneAdmin 传入）
//
// 实时相机与 OCR 已从界面移除；主进程 relay 仍保留，负责手机文件接收。

import { useEffect, useRef, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { Tabs } from 'antd';
import { useLocale } from '../../../../store/LocaleContext';

type RelayInfo = {
  url: string;
  port: number;
  ip: string;
  ips: string[];
  valid: boolean;
};

interface CameraPanelProps {
  filesTab?: { label: ReactNode; children: ReactNode };
}

export default function CameraPanel({ filesTab }: CameraPanelProps) {
  const { t } = useLocale();
  const [info, setInfo] = useState<RelayInfo | null>(null);
  const [qr, setQr] = useState('');
  const [selectedIp, setSelectedIp] = useState('');
  const loadRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let disposed = false;
    const ipc = window.ipcRenderer;

    const load = async (attempt = 0): Promise<void> => {
      const relay = (await ipc.invoke('camera:relay-info')) as RelayInfo | null;
      if (disposed) return;
      if (!relay) {
        // 主进程服务刚启动（生成证书需一两秒）时重试几次
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1500));
          if (!disposed) return load(attempt + 1);
          return;
        }
        setInfo(null);
        return;
      }
      setInfo(relay);
      setSelectedIp((prev) => (relay.ips.includes(prev) ? prev : relay.ip));
    };
    loadRef.current = load;

    const onRelayChanged = () => {
      void load();
    };
    ipc.on('camera:relay-changed', onRelayChanged);
    void load();
    // attach 不能省：手机发来的文件事件靠它转发给当前窗口
    void ipc.invoke('camera:attach');

    return () => {
      disposed = true;
      ipc.off('camera:relay-changed', onRelayChanged);
      ipc.invoke('camera:detach').catch(() => {});
    };
  }, []);

  const displayUrl = info && info.valid && selectedIp ? `https://${selectedIp}:${info.port}/` : '';

  useEffect(() => {
    if (!displayUrl) {
      setQr('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(displayUrl, { width: 232, margin: 1 }).then((dataUrl) => {
      if (!cancelled) setQr(dataUrl);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [displayUrl]);

  const recheckButton = (
    <button
      onClick={() => void loadRef.current()}
      style={{
        marginTop: 10,
        padding: '6px 14px',
        borderRadius: 6,
        border: '1px solid #91caff',
        background: '#e6f4ff',
        color: '#0958d9',
        cursor: 'pointer',
        fontSize: 13,
      }}
    >
      {t('camera.recheck')}
    </button>
  );

  return (
    <div style={{ height: '100%', padding: '4px 8px 12px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto', width: '100%', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <style>{`
          /* antd v6：body-holder > body > .ant-tabs-content(每个 pane 本体)，
             没有 content-holder/tabpane 这些 v5 类名，必须按 v6 撑满高度链。 */
          .cam-fill-tabs { flex: 1; min-height: 0; display: flex; flex-direction: column; }
          .cam-fill-tabs > .ant-tabs-nav { flex-shrink: 0; }
          .cam-fill-tabs .ant-tabs-body-holder { flex: 1; min-height: 0; overflow: hidden; }
          .cam-fill-tabs .ant-tabs-body { height: 100%; }
          .cam-fill-tabs .ant-tabs-content { height: 100%; }
          .cam-fill-tabs .ant-tabs-content-active { display: flex; flex-direction: column; }
        `}</style>
        <Tabs
          className="cam-fill-tabs"
          defaultActiveKey="connect"
          items={[
            {
              key: 'connect',
              label: `🔗 ${t('camera.tabConnect')}`,
              forceRender: true,
              children: (
                <div style={{ maxWidth: 420 }}>
                  <div style={{ color: '#333', fontSize: 15, lineHeight: 2 }}>
                    <div>{t('camera.step1')}</div>
                    <div>{t('camera.step2')}</div>
                    <div>{t('camera.step3')}</div>
                  </div>

                  {info && !info.valid && (
                    <div
                      style={{
                        marginTop: 12,
                        padding: '10px 12px',
                        background: '#fff1f0',
                        border: '1px solid #ffa39e',
                        borderRadius: 8,
                        fontSize: 13,
                        color: '#cf1322',
                        lineHeight: 1.6,
                      }}
                    >
                      {t('camera.noLan')}
                      <div>{recheckButton}</div>
                    </div>
                  )}

                  {qr && (
                    <div style={{ marginTop: 16, textAlign: 'center' }}>
                      <img
                        src={qr}
                        alt="QR"
                        style={{ width: 232, height: 232, borderRadius: 12, border: '1px solid #e3e9f2', background: '#fff' }}
                      />
                    </div>
                  )}

                  {displayUrl && (
                    <div style={{ marginTop: 12, textAlign: 'center', fontSize: 13, color: '#666' }}>
                      {t('camera.urlLabel')}
                      <div
                        style={{
                          marginTop: 6,
                          fontFamily: 'monospace',
                          fontSize: 15,
                          color: '#0958d9',
                          fontWeight: 600,
                        }}
                      >
                        {displayUrl}
                      </div>
                    </div>
                  )}

                  {info && info.ips.length > 1 && (
                    <div style={{ marginTop: 12, fontSize: 13, color: '#666', lineHeight: 1.8 }}>
                      <div>{t('camera.chooseIp')}</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {info.ips.map((ip) => (
                          <button
                            key={ip}
                            onClick={() => setSelectedIp(ip)}
                            style={{
                              padding: '3px 10px',
                              borderRadius: 14,
                              border: `1px solid ${ip === selectedIp ? '#0958d9' : '#d9d9d9'}`,
                              background: ip === selectedIp ? '#e6f4ff' : '#fff',
                              color: ip === selectedIp ? '#0958d9' : '#555',
                              cursor: 'pointer',
                              fontSize: 12,
                              fontFamily: 'monospace',
                            }}
                          >
                            {ip}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ marginTop: 8 }}>{recheckButton}</div>

                  <div
                    style={{
                      marginTop: 12,
                      padding: '10px 12px',
                      background: '#fff7e6',
                      border: '1px solid #ffd591',
                      borderRadius: 8,
                      fontSize: 13,
                      color: '#ad6800',
                      lineHeight: 1.6,
                    }}
                  >
                    {t('camera.certHint')}
                    <div style={{ marginTop: 4 }}>{t('camera.wifiHint')}</div>
                  </div>
                </div>
              ),
            },
            ...(filesTab ? [{ key: 'files', label: filesTab.label, children: filesTab.children }] : []),
          ]}
        />
      </div>
    </div>
  );
}

CameraPanel.displayName = 'CameraPanel';
