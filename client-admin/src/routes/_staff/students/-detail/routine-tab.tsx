/**
 * The routine this student attends: their section's periods, with only their
 * own elective / religion and the programs they are enrolled in.
 */
import { Skeleton, ErrorState } from '@biddaloy/ui/components';
import { useResolveRoutine } from '@biddaloy/ui/hooks';
import { useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { tenantTodayIso, toIsoDate } from '@biddaloy/ui/utils';

import { RoutinesTab } from '../../staff/-detail/routines-tab';

/** Fourteen weeks, so a fifth-weekday monthly class appears and a vacation does not empty it. */
function fourteenWeeksFrom(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + 97);
  return toIsoDate(date);
}

export function RoutineTab({ studentId }: { studentId: string }) {
  const { t } = useTranslation('routines');
  const from = tenantTodayIso(useTenantRegionConfig());
  const query = useResolveRoutine({ student_id: studentId, from, to: fourteenWeeksFrom(from) });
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
