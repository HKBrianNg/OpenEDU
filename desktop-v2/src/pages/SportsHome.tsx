import type { PluginRouteProps } from '../../../desktop-v2-plugin/shared/pluginTypes';
import { sportsApi } from '../platformApis';
import { ModuleHome } from './ModuleHome';
import { PLUGIN_SLOTS } from '../pluginSlots';

export function SportsHome({ ctx, navigate }: PluginRouteProps) {
  const sports = sportsApi.getSports();

  if (sports.length === 0) {
    const sportsSlot = PLUGIN_SLOTS.find((slot) => slot.id === 'sports');
    if (sportsSlot) return <ModuleHome slot={sportsSlot} ctx={ctx} navigate={navigate} />;
  }

  return (
    <div style={{ maxWidth: 920, margin: '0 auto', padding: '16px 0 32px' }}>
      {sports.length === 0 ? (
        <div style={{ padding: 48, textAlign: 'center', color: '#999' }}>
          {ctx.t('sports.empty', '尚未安裝任何體育插件')}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: 14,
          }}
        >
          {sports.map((sport) => (
            <div
              key={sport.id}
              role="button"
              tabIndex={0}
              onClick={() => navigate(sport.route)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') navigate(sport.route);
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
              <div style={{ fontSize: 40, marginBottom: 10 }}>{sport.icon ?? '🏅'}</div>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{sport.title}</div>
              {sport.description && (
                <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>{sport.description}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
