import type { PluginRouteProps } from '../../../desktop-v2-plugin/shared/pluginTypes';
import { dashboardApi } from '../platformApis';
import { ModuleHome } from './ModuleHome';
import { PLUGIN_SLOTS } from '../pluginSlots';

export function DashboardHome({ ctx, navigate }: PluginRouteProps) {
  const entries = dashboardApi.getDashboard();

  if (entries.length === 0) {
    const dashboardSlot = PLUGIN_SLOTS.find((slot) => slot.id === 'dashboard');
    if (dashboardSlot) return <ModuleHome slot={dashboardSlot} ctx={ctx} navigate={navigate} />;
  }

  return (
    <div style={{ maxWidth: 920, margin: '0 auto', padding: '16px 0 32px' }}>
      {entries.length === 0 ? (
        <div style={{ padding: 48, textAlign: 'center', color: '#999' }}>
          {ctx.t('dashboard.empty', '尚未安裝任何儀表板插件')}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: 14,
          }}
        >
          {entries.map((entry) => (
            <div
              key={entry.id}
              role="button"
              tabIndex={0}
              onClick={() => navigate(entry.route)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') navigate(entry.route);
              }}
              style={{
                padding: 20,
                borderRadius: 14,
                border: '1px solid #e5e7eb',
                background: '#fff',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 40, marginBottom: 10 }}>{entry.icon ?? '📊'}</div>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{entry.title}</div>
              {entry.description && (
                <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>{entry.description}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
