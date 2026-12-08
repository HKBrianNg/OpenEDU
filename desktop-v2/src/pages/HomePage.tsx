import { Grid } from 'antd';
import { ModuleCard } from '../components/ModuleCard';
import { useLocale } from '../store/appContext';
import { PLUGIN_SLOTS } from '../pluginSlots';

const { useBreakpoint } = Grid;

interface HomePageProps {
  onNavigate: (route: string) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const screens = useBreakpoint();
  const { t } = useLocale();

  const cols = screens.xs ? 1 : screens.md ? 4 : screens.sm ? 2 : 1;

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '8px 0 32px' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, minmax(140px, 1fr))`,
          gap: 12,
        }}
      >
        {PLUGIN_SLOTS.map((slot) => (
          <ModuleCard
            key={slot.id}
            icon={<span>{slot.icon}</span>}
            title={t(slot.titleKey)}
            description={t(slot.descKey)}
            gradient={slot.gradient}
            onClick={() => onNavigate(slot.route)}
          />
        ))}
      </div>
    </div>
  );
}
