/**
 * Every period one teacher has in the current year's routine, as one weekly
 * grid per shift. Admins click a period to open that section's routine with
 * the period highlighted; everyone else only reads.
 */
import { Permission, workingWeekdays } from '@biddaloy/shared';
import { EmptyState, ErrorState, RoutineWeekTable, Skeleton } from '@biddaloy/ui/components';
import {
  useAcademicYears,
  useAllSubjects,
  useCalendarSettings,
  useHasPermission,
  usePeriodSlots,
  useRooms,
  useRoutines,
  useRoutineSlots,
  useSectionLookup,
  useShifts,
  type RoutineSlot,
} from '@biddaloy/ui/hooks';
import { useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { tenantTodayIso } from '@biddaloy/ui/utils';
import { Link } from '@tanstack/react-router';
import { CalendarClockIcon } from 'lucide-react';

import { subjectName } from '../../routines/-subject-name';

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function RoutinesTab({ teacherId }: { teacherId: string }) {
  const { t } = useTranslation('routines');
  const canManage = useHasPermission(Permission.ROUTINE_MANAGE);
  const tenantConfig = useTenantRegionConfig();
  const yearsQuery = useAcademicYears({});
  const routinesQuery = useRoutines();
  const currentYearId = yearsQuery.data?.data.find((year) => year.is_current)?.id;
  // Same pick as the builder: published, else (admins only) the newest draft.
  const ofYear = (routinesQuery.data ?? [])
    .filter((r) => r.academic_year_id === currentYearId && (canManage || r.state !== 'DRAFT'))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const routine = ofYear.find((r) => r.state === 'PUBLISHED') ?? ofYear[0];
  const slotsQuery = useRoutineSlots(routine?.id);
  const sectionLookup = useSectionLookup();
  const shiftsQuery = useShifts();

  const queries = [yearsQuery, routinesQuery, sectionLookup, shiftsQuery];
  if (routine) queries.push(slotsQuery as never);
  if (queries.some((q) => q.isError)) {
    return (
      <ErrorState
        message={t('myRoutine.error.message')}
        retryLabel={t('myRoutine.error.retry')}
        onRetry={() => queries.forEach((q) => void q.refetch())}
      />
    );
  }
  if (queries.some((q) => q.isPending)) return <Skeleton className="h-40 w-full" />;

  const today = tenantTodayIso(tenantConfig);
  const slots = (slotsQuery.data ?? [])
    .filter(
      ({ slot, teacher_ids }) =>
        teacher_ids.includes(teacherId) &&
        slot.valid_from <= today &&
        (slot.valid_to === null || slot.valid_to >= today),
    )
    .map(({ slot }) => slot);
  const shifts = (shiftsQuery.data?.data ?? []).filter((shift) =>
    slots.some((slot) => sectionLookup.data?.[slot.section_id]?.shiftId === shift.id),
  );

  if (shifts.length === 0) {
    return (
      <EmptyState
        icon={<CalendarClockIcon aria-hidden="true" />}
        title={t('teacherRoutine.emptyTitle')}
        explanation={t('teacherRoutine.emptyExplanation')}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {shifts.map((shift) => (
        <ShiftGrid
          key={shift.id}
          shiftId={shift.id}
          shiftName={shift.name}
          slots={slots.filter((s) => sectionLookup.data?.[s.section_id]?.shiftId === shift.id)}
          teacherId={teacherId}
          canManage={canManage}
        />
      ))}
    </div>
  );
}

function ShiftGrid({
  shiftId,
  shiftName,
  slots,
  teacherId,
  canManage,
}: {
  shiftId: string;
  shiftName: string;
  slots: RoutineSlot[];
  teacherId: string;
  canManage: boolean;
}) {
  const { t, i18n } = useTranslation('routines');
  const periodsQuery = usePeriodSlots(shiftId);
  const calendarQuery = useCalendarSettings();
  const sectionLookup = useSectionLookup();
  const subjectsQuery = useAllSubjects();
  const roomsQuery = useRooms();

  function box(slot: RoutineSlot) {
    const section = sectionLookup.data?.[slot.section_id];
    const room = roomsQuery.data?.data.find((r) => r.id === slot.room_id);
    const body = (
      <>
        <span className="font-medium">
          {section ? `${section.className} ${section.sectionName}` : '—'}
        </span>
        <span className="text-caption">
          {subjectName(
            subjectsQuery.data?.find((s) => s.id === slot.subject_id),
            i18n.language,
          )}
        </span>
        {room && (
          <span className="text-caption text-text-secondary">
            {t('roomsPanel.roomName', { roomNo: room.room_no })}
          </span>
        )}
        {slot.recurrence !== 'WEEKLY' && (
          <span className="text-caption">{t(`grid.recurrence.${slot.recurrence}`)}</span>
        )}
      </>
    );
    const className =
      'flex w-full flex-col items-start gap-0.5 rounded-md border border-border-subtle bg-surface px-2 py-1.5 text-start';
    return canManage && section ? (
      <Link
        key={slot.id}
        to="/routines/$sectionId"
        params={{ sectionId: slot.section_id }}
        search={{ classId: section.classId, highlight: slot.id, teacher: teacherId }}
        className={`${className} hover:border-primary`}
      >
        {body}
      </Link>
    ) : (
      <div key={slot.id} className={className}>
        {body}
      </div>
    );
  }

  if (periodsQuery.isError || calendarQuery.isError) {
    return (
      <ErrorState
        message={t('myRoutine.error.message')}
        retryLabel={t('myRoutine.error.retry')}
        onRetry={() => {
          void periodsQuery.refetch();
          void calendarQuery.refetch();
        }}
      />
    );
  }
  if (periodsQuery.isPending || calendarQuery.isPending)
    return <Skeleton className="h-40 w-full" />;

  const weekdays = workingWeekdays(calendarQuery.data.weeklyOffDays);

  return (
    <RoutineWeekTable
      caption={shiftName}
      weekdays={weekdays}
      weekdayLabels={Object.fromEntries(
        weekdays.map((day) => [day, t(`grid.weekday.${WEEKDAY_KEYS[day]!}`)]),
      )}
      periods={periodsQuery.data}
      renderCell={(day, periodId) =>
        slots.filter((s) => s.weekday === day && s.period_slot_id === periodId).map(box)
      }
    />
  );
}
