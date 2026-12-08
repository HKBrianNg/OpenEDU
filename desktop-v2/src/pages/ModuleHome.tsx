import { Button, Space, Tag, Typography } from 'antd';
import type { PluginRouteProps } from '../../../desktop-v2-plugin/shared/pluginTypes';
import type { PluginSlot } from '../pluginSlots';
import { useTheme } from '../store/appContext';

const { Paragraph, Title } = Typography;

interface ModuleHomeProps extends PluginRouteProps {
  slot: PluginSlot;
}

export function ModuleHome({ slot, ctx, navigate }: ModuleHomeProps) {
  const { isDark } = useTheme();
  const title = ctx.t(slot.titleKey, slot.titleKey);
  const description = ctx.t(slot.descKey, slot.descKey);
  const muted = isDark ? '#8b949e' : '#6b7280';
  const text = isDark ? '#e5e7eb' : '#1f2937';
  const border = isDark ? '#303640' : '#e5e7eb';

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '8px 0 32px' }}>
      <div
        style={{
          height: 180,
          borderRadius: 16,
          background: slot.gradient,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 72,
        }}
      >
        {slot.icon}
      </div>

      <div style={{ marginTop: 20 }}>
        <Space wrap>
          <Title level={2} style={{ color: text, margin: 0 }}>
            {title}
          </Title>
          <Tag color="blue">{ctx.t('module.core', '核心模塊')}</Tag>
        </Space>
        <Paragraph style={{ color: muted, marginTop: 10, marginBottom: 6 }}>{description}</Paragraph>
        <Paragraph style={{ color: muted, marginBottom: 18 }}>
          {ctx.t('module.pluginHint', '核心功能已內置；安裝插件後即可啟用完整功能。')}
        </Paragraph>

        <div style={{ borderTop: `1px solid ${border}`, paddingTop: 18 }}>
          <Paragraph style={{ color: muted }}>
            {ctx.t('module.empty', '此模塊尚未安裝插件')}
          </Paragraph>
          <Button type="primary" onClick={() => navigate('/marketplace')}>
            {ctx.t('module.browsePlugins', '前往插件商店')}
          </Button>
        </div>
      </div>
    </div>
  );
}
