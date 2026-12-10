import type { PluginRouteProps } from '../../../desktop-v2-plugin/shared/pluginTypes';
import { gamesApi } from '../platformApis';
import { ModuleHome } from './ModuleHome';
import { PLUGIN_SLOTS } from '../pluginSlots';

export function GamesHome({ ctx, navigate }: PluginRouteProps) {
  const games = gamesApi.getGames();

  if (games.length === 0) {
    const gamesSlot = PLUGIN_SLOTS.find((slot) => slot.id === 'games');
    if (gamesSlot) return <ModuleHome slot={gamesSlot} ctx={ctx} navigate={navigate} />;
  }

  return (
    <div style={{ maxWidth: 920, margin: '0 auto', padding: '16px 0 32px' }}>
      {games.length === 0 ? (
        <div style={{ padding: 48, textAlign: 'center', color: '#999' }}>
          {ctx.t('games.empty', '尚未安裝任何遊戲')}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: 14,
          }}
        >
          {games.map((game) => (
            <div
              key={game.id}
              role="button"
              tabIndex={0}
              onClick={() => navigate(game.route)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') navigate(game.route);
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
              <div style={{ fontSize: 40, marginBottom: 10 }}>{game.icon ?? '🎮'}</div>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{game.title}</div>
              {game.description && (
                <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>{game.description}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
