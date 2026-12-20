import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Clock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { STATUS_TONE_CLASSES, type StatusTone } from '../lib/statusTheme';

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  count?: number;
  className?: string;
  size?: 'xs' | 'sm';
  iconVariant?: 'default' | 'alert';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  tone,
  label,
  count,
  className = '',
  size = 'xs',
  iconVariant = 'default',
}) => {
  const styles = STATUS_TONE_CLASSES[tone];
  const Icon =
    tone === 'completed'
      ? CheckCircle2
      : tone === 'error'
      ? XCircle
      : tone === 'in_progress'
      ? RefreshCw
      : tone === 'pending'
      ? iconVariant === 'alert'
        ? AlertTriangle
        : Clock
      : CircleDashed;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg font-bold whitespace-nowrap ${
        size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]'
      } ${styles.badge} ${className}`}
    >
      <Icon className={size === 'sm' ? 'w-3.5 h-3.5 shrink-0' : 'w-3 h-3 shrink-0'} aria-hidden="true" />
      <span>{label}</span>
      {typeof count === 'number' && (
        <span className="tabular-nums opacity-90">({count})</span>
      )}
    </span>
  );
};
