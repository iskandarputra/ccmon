/**
 * @file PageHeader.tsx
 * @brief Consistent page context bar: title, subtitle, scope picker, range picker, and view actions.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import type { ReactNode } from 'react';
import { ScopePicker } from '../ScopePicker';
import { RangePicker } from '../RangePicker';
import { useUsageStore } from '../../store/useUsageStore';

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  showScope?: boolean;
  showRange?: boolean;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  subtitle,
  showScope = true,
  showRange = true,
  actions,
}: PageHeaderProps) {
  const hasSnapshot = useUsageStore((s) => !!s.snapshot);

  return (
    <header className="page-header">
      <div className="page-header-left">
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      <div className="page-header-controls">
        {actions}
        {showScope && <ScopePicker />}
        {showRange && hasSnapshot && <RangePicker />}
      </div>
    </header>
  );
}
