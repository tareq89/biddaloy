/**
 * The routine this student attends: their section's periods, with only their
 * own elective / religion and the programs they are enrolled in.
 */
import { Skeleton, ErrorState } from '@biddaloy/ui/components';
import { useResolveRoutine } from '@biddaloy/ui/hooks';
import { useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { tenantTodayIso, toIsoDate } from '@biddaloy/ui/utils';

import { RoutinesTab } from '../../staff/-detail/routines-tab';

/** Six weeks, so alternate-week and monthly classes appear and a short vacation does not empty it. */
function sixWeeksFrom(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + 41);
  return toIsoDate(date);
}

export function RoutineTab({ studentId }: { studentId: string }) {
  const { t } = useTranslation('routines');
  const from = tenantTodayIso(useTenantRegionConfig());
  const query = useResolveRoutine({ student_id: studentId, from, to: sixWeeksFrom(from) });
  if (query.isError) {
    return (
      <ErrorState
        message={t('myRoutine.error.message')}
        retryLabel={t('myRoutine.error.retry')}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  return <RoutinesTab slotIds={new Set(query.data.map((slot) => slot.routine_slot_id))} />;
}
