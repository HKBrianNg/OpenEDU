import type { ReactNode } from 'react';
import { Card } from 'antd';

interface ModuleCardProps {
  icon: ReactNode;
  title: string;
  description: string;
  gradient: string;
  onClick: () => void;
}

export function ModuleCard({ icon, title, description, gradient, onClick }: ModuleCardProps) {
  return (
    <Card hoverable className="plugin-card" onClick={onClick} style={{ borderRadius: 12, overflow: 'hidden' }}>
      <div
        style={{
          height: 72,
          margin: '-14px -14px 10px',
          background: gradient,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 40,
        }}
      >
        {icon}
      </div>
      <div style={{ fontWeight: 600, fontSize: 15 }}>{title}</div>
      <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>{description}</div>
    </Card>
  );
}
