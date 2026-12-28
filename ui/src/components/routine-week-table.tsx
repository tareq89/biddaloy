/**
 * Read-only week of one shift: days down the side, periods across the top,
 * a break as one narrow column. A cell may hold several periods (biweekly, or
 * a teacher view), so the caller renders the cell's content.
 */
import * as React from 'react';

import { useRegionConfig, useTranslation } from '../i18n';
import { cn } from '../primitives/lib/utils';
import { formatTime } from '../utils/date';
import { formatNumber } from '../utils/number';

import type { RoutineGridPeriodRow } from './routine-grid';

export interface RoutineWeekTableProps {
  caption: string;
  weekdays: number[];
  weekdayLabels: Record<number, string>;
  periods: RoutineGridPeriodRow[];
  renderCell: (weekday: number, periodSlotId: string) => React.ReactNode;
}

export function RoutineWeekTable({
  caption,
  weekdays,
  weekdayLabels,
  periods,
  renderCell,
}: RoutineWeekTableProps) {
  const { t } = useTranslation('routines');
  const config = useRegionConfig();

  return (
    <div className="overflow-x-auto rounded-lg border border-border-subtle bg-surface">
      <table className="w-full border-separate border-spacing-0">
        <caption className="px-4 py-2 text-start font-medium">{caption}</caption>
        <thead className="bg-muted text-label text-text-secondary">
          <tr>
            <th scope="col" className="h-10 px-4 text-start font-medium">
              {t('grid.dayColumn')}
            </th>
            {periods.map((period) => (
              <th
                key={period.id}
                scope="col"
                className={cn(
                  'px-2 py-1 text-start font-medium',
                  period.kind === 'BREAK' && 'w-8 px-1',
                )}
              >
                <span className="block">
                  {period.kind === 'BREAK'
                    ? (period.name ?? t('grid.breakUnnamed'))
                    : t('agenda.periodLabel', { sequence: formatNumber(period.sequence, config) })}
                </span>
                <span
                  className={cn(
                    'block text-caption font-normal',
                    period.kind !== 'BREAK' && 'whitespace-nowrap',
                  )}
                >
                  {formatTime(period.starts_at, config)} – {formatTime(period.ends_at, config)}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weekdays.map((weekday, rowIndex) => (
            <tr key={weekday}>
              <th scope="row" className="px-4 py-2 text-start align-top font-medium">
                {weekdayLabels[weekday]}
              </th>
              {periods.map((period) =>
                period.kind === 'BREAK' ? (
                  rowIndex === 0 && (
                    <td key={period.id} rowSpan={weekdays.length} className="w-8 bg-muted" />
                  )
                ) : (
                  <td key={period.id} className="min-w-28 p-1 align-top">
                    <div className="flex flex-col gap-1">{renderCell(weekday, period.id)}</div>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
