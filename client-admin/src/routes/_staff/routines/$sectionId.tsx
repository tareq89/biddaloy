/**
 * [21.8.1] The keyboard grid builder for one section's week. `?classId=`
 * (set by `index.tsx`'s `Link`) is how this page finds the section's
 * class — there is no `GET /classes/sections/:id` endpoint to fetch a
 * section standalone, so this reuses `useClassSections(classId)` the
 * same way `attendance/register.tsx` does, rather than adding a new
 * server route out of this ticket's territory. Opened by a direct URL
 * with no `classId` (bookmarked link, browser back), the page shows a
 * message to navigate from `/routines` instead of guessing.
 *
 * `RoutineSlotsService`'s `Routine` document is scoped to an academic
 * year, not a section — every section on that year shares one document,
 * and a slot's own `section_id` is what narrows it down. This page picks
 * the section's academic year's `PUBLISHED` routine if one exists,
 * otherwise its most-recently-created `DRAFT`. With neither, the empty state
 * offers to create the year's draft routine.
 */
import { workingWeekdays, teacherLabel } from '@biddaloy/shared';
import { ApiError, getActiveTenant } from '@biddaloy/ui/api';
import {
  Card,
  EmptyState,
  RoutineGrid,
  routineCellKey,
  Skeleton,
  StatusBadge,
  toast,
  type RoutineGridCell,
} from '@biddaloy/ui/components';
import {
  useAcademicYears,
  useAssignTeacherAssignment,
  useClassSections,
  useCalendarSettings,
  useCreateRoutine,
  useCreateRoutineSlot,
  useDeleteRoutineSlot,
  usePeriodSlots,
  useRoutines,
  useRoutineSlots,
  useSchoolSettings,
  useAllSubjects,
  useAllTeachers,
  useUpdateRoutineSlot,
  useWorkload,
  conflictViolations,
  type ConstraintViolation,
  type ConstraintWarning,
} from '@biddaloy/ui/hooks';
import { useRegionConfig, useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { DetailShell, PageContainer, PageHeader } from '@biddaloy/ui/shells';
import { formatNumber, formatTime, tenantTodayIso } from '@biddaloy/ui/utils';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { SendIcon, TableIcon, WandSparklesIcon } from 'lucide-react';
import * as React from 'react';
import { z } from 'zod';

import { loadRouteNamespaces } from '../../../route-loaders';

import { BuilderDayList } from './-builder-day-list';
import { CellPicker, PROGRAM_OPTION_PREFIX, type CellPickerValue } from './-cell-picker';
import { ConflictList } from './-conflict-list';
import { FillAssistDialog } from './-fill-assist-dialog';
import { subjectName } from './-subject-name';
import { WorkloadPanel } from './-workload-panel';

function isUnchanged(a: CellPickerValue, b: CellPickerValue): boolean {
  return (
    a.subjectId === b.subjectId &&
    a.recurrence === b.recurrence &&
    a.recurrenceOffset === b.recurrenceOffset &&
    a.roomId === b.roomId &&
    [...a.teacherIds].sort().join() === [...b.teacherIds].sort().join()
  );
}

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const searchSchema = z.object({
  classId: z.string().uuid().optional().catch(undefined),
  // A period another screen asks the admin to change, and whose teacher it is about.
  highlight: z.string().uuid().optional().catch(undefined),
  teacher: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute('/_staff/routines/$sectionId')({
  validateSearch: searchSchema,
  loader: () => loadRouteNamespaces('routines', 'common'),
  component: RoutineBuilderPage,
});

interface ActiveCell {
  weekday: number;
  periodSlotId: string;
  initialFilter?: string;
}

function RoutineBuilderPage() {
  const { t, i18n } = useTranslation('routines');
  const config = useRegionConfig();
  const tenantConfig = useTenantRegionConfig();
  const navigate = useNavigate();
  const { sectionId } = Route.useParams();
  const { classId, highlight, teacher: flaggedTeacher } = Route.useSearch();
  const schoolId = getActiveTenant() ?? '';

  const sectionsQuery = useClassSections(classId);
  const section = sectionsQuery.data?.find((candidate) => candidate.id === sectionId);

  const routinesQuery = useRoutines();
  const routine =
    routinesQuery.data?.find(
      (candidate) =>
        candidate.academic_year_id === section?.class.academic_year_id &&
        candidate.state === 'PUBLISHED',
    ) ??
    routinesQuery.data
      ?.filter((candidate) => candidate.academic_year_id === section?.class.academic_year_id)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];

  const periodSlotsQuery = usePeriodSlots(section?.class.shift_id ?? undefined);
  const calendarSettingsQuery = useCalendarSettings();
  const settingsQuery = useSchoolSettings(schoolId);
  const slotsQuery = useRoutineSlots(routine?.id);
  const subjectsQuery = useAllSubjects({}, { includePrograms: true });
  const teachersQuery = useAllTeachers();
  useWorkload(routine?.id); // warms the cache `WorkloadPanel` reads

  const academicYearsQuery = useAcademicYears({});
  const createRoutine = useCreateRoutine();
  const assignTeacher = useAssignTeacherAssignment();
  // Assignments finish after the save: only the newest save on the shown section owns the warnings.
  const removedRef = React.useRef(new Set<string>());
  const latestSaveRef = React.useRef(0);
  const sectionIdRef = React.useRef(sectionId);
  sectionIdRef.current = sectionId;
  const createSlot = useCreateRoutineSlot(routine?.id ?? '');
  const updateSlot = useUpdateRoutineSlot(routine?.id ?? '');
  const deleteSlot = useDeleteRoutineSlot(routine?.id ?? '');

  const [activeCell, setActiveCell] = React.useState<ActiveCell | null>(null);
  // [1047] Identity of the cell whose picker is open right now, readable
  // from inside an already-in-flight save's `.then`/`.catch`. Each open
  // creates a fresh `ActiveCell` object, so the object itself is the
  // token: a response that comes back after the user closed the picker
  // (or moved to another cell) no longer matches, and is dropped rather
  // than showing the previous cell's conflict over the new one.
  const activeCellRef = React.useRef<ActiveCell | null>(activeCell);
  activeCellRef.current = activeCell;
  const [violations, setViolations] = React.useState<ConstraintViolation[]>([]);
  const [warnings, setWarnings] = React.useState<ConstraintWarning[]>([]);
  const [fillAssistOpen, setFillAssistOpen] = React.useState(false);

  const backToList = {
    label: t('builder.backToList'),
    onClick: () => void navigate({ to: '/routines', search: { classId } }),
  };
  const problem = (
    title: string,
    explanation: string,
    action: { label: string; onClick: () => void },
    known?: { name: string },
  ) => {
    const empty = (
      <EmptyState
        title={title}
        explanation={explanation}
        action={action}
        icon={<TableIcon aria-hidden="true" />}
      />
    );
    return known ? (
      <DetailShell name={known.name}>{empty}</DetailShell>
    ) : (
      <PageContainer>
        <PageHeader title={t('builder.backToList')} />
        {empty}
      </PageContainer>
    );
  };

  if (!classId) {
    return problem(t('builder.noClassIdTitle'), t('builder.noClassIdExplanation'), backToList);
  }

  if (sectionsQuery.isPending || routinesQuery.isPending) {
    return (
      <PageContainer>
        <div aria-busy="true" className="flex flex-col gap-4">
          <span className="sr-only">{t('builder.loading')}</span>
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="h-5 w-1/2" />
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      </PageContainer>
    );
  }

  if (!section) {
    return problem(
      t('builder.sectionNotFound'),
      t('builder.sectionNotFoundExplanation'),
      backToList,
    );
  }

  const sectionTitle = t('builder.title', {
    className: section.class.name,
    sectionName: section.section_name,
  });

  if (!section.class.shift_id) {
    return problem(
      t('builder.noShiftTitle'),
      t('builder.noShiftExplanation'),
      {
        label: t('builder.openClass'),
        onClick: () => void navigate({ to: '/classes/$classId', params: { classId } }),
      },
      { name: sectionTitle },
    );
  }

  if (!routine) {
    return problem(
      t('builder.noRoutineTitle'),
      t('builder.noRoutineExplanation'),
      {
        label: t('builder.createRoutineAction'),
        onClick: () => {
          if (createRoutine.isPending) return; // a double click must not POST twice
          const year =
            academicYearsQuery.data?.data.find((y) => y.id === section.class.academic_year_id)
              ?.name ?? '';
          createRoutine.mutate(
            {
              academic_year_id: section.class.academic_year_id,
              name: t('builder.createRoutineName', { year }),
            },
            {
              onSuccess: () => toast.success(t('builder.createRoutineToast')),
              onError: () => toast.error(t('builder.createRoutineError')),
            },
          );
        },
      },
      { name: sectionTitle },
    );
  }

  const weekdays = workingWeekdays(calendarSettingsQuery.data?.weeklyOffDays ?? [5]);
  const weekdayLabels = Object.fromEntries(
    weekdays.map((weekday) => [weekday, t(`grid.weekday.${WEEKDAY_KEYS[weekday]}`)]),
  );
  const periods = (periodSlotsQuery.data ?? []).map((slot) => ({
    id: slot.id,
    sequence: slot.sequence,
    kind: slot.kind,
    name: slot.name,
    starts_at: slot.starts_at,
    ends_at: slot.ends_at,
  }));

  // [21.8.1] `update()` closes an edited row rather than deleting it (D4),
  // so after one edit two rows can share the same weekday/period_slot_id —
  // one active, one superseded. Filtering to rows effective today keeps
  // the grid (and `activeCellSlot`/`handleClearCell` below, which both
  // read `sectionSlots`) pointed at the live row, not the historical one —
  // same predicate `greedy-fill.service.ts` already uses server-side.
  // The school's day, not the browser's: the server refuses a change dated before its own today.
  const today = tenantTodayIso(tenantConfig);
  const sectionSlots = (slotsQuery.data ?? []).filter(
    (entry) =>
      entry.slot.section_id === sectionId &&
      entry.slot.valid_from <= today &&
      (entry.slot.valid_to === null || entry.slot.valid_to >= today),
  );
  const cells: Record<string, RoutineGridCell> = {};
  const teacherNameDisplay = calendarSettingsQuery.data?.teacherNameDisplay;
  for (const entry of sectionSlots) {
    const key = routineCellKey(entry.slot.weekday, entry.slot.period_slot_id);
    const part = {
      subjectLabel: subjectName(
        subjectsQuery.data?.find((subject) => subject.id === entry.slot.subject_id),
        i18n.language,
      ),
      teacherLabels: entry.teacher_ids.map((id) => {
        const teacher = teachersQuery.data?.find((row) => row.id === id);
        return teacher
          ? teacherLabel(teacher.user.full_name, teacher.short_name, teacherNameDisplay)
          : '—';
      }),
    };
    const first = cells[key];
    if (first) {
      const { recurrence } = entry.slot;
      first.parts = [
        ...(first.parts ?? [
          {
            subjectLabel: first.subjectLabel,
            teacherLabels: first.teacherLabels,
            recurrence: first.recurrence,
          },
        ]),
        { ...part, recurrence },
      ];
      first.hasWarning ||= entry.warnings.length > 0;
      first.flagged ||= entry.slot.id === highlight;
      continue;
    }
    cells[key] = {
      slotId: entry.slot.id,
      ...part,
      recurrence: entry.slot.recurrence,
      hasViolation: false,
      hasWarning: entry.warnings.length > 0,
      flagged: entry.slot.id === highlight,
    };
  }

  function cellSlots(weekday: number, periodSlotId: string): typeof sectionSlots {
    return sectionSlots.filter(
      (entry) => entry.slot.weekday === weekday && entry.slot.period_slot_id === periodSlotId,
    );
  }

  function activeCellSlot(): (typeof sectionSlots)[number] | undefined {
    if (!activeCell) return undefined;
    return cellSlots(activeCell.weekday, activeCell.periodSlotId)[0];
  }

  function toValue(entry: (typeof sectionSlots)[number]): CellPickerValue {
    return {
      slotId: entry.slot.id,
      subjectId: entry.slot.subject_id,
      teacherIds: entry.teacher_ids,
      recurrence: entry.slot.recurrence,
      recurrenceOffset: entry.slot.recurrence_offset,
      roomId: entry.slot.room_id ?? null,
    };
  }

  /** What one tab writes: a subject, or a program that has no hidden subject yet. */
  function pickOf(subjectId: string) {
    return subjectId.startsWith(PROGRAM_OPTION_PREFIX)
      ? { program_id: subjectId.slice(PROGRAM_OPTION_PREFIX.length) }
      : { subject_id: subjectId };
  }

  /** Removals first (they free teachers and rooms), then edits, then new classes.
   * Stops at the first failure; what was saved stays saved. */
  async function handleSaveAll(values: CellPickerValue[]): Promise<CellPickerValue[]> {
    if (!activeCell || !routine) return values;
    const savingCell = activeCell;
    const current = cellSlots(savingCell.weekday, savingCell.periodSlotId);
    const done = values.map((value) => ({ ...value }));
    const found: ConstraintWarning[] = [];
    try {
      const kept = new Set(values.map((value) => value.slotId));
      for (const entry of current) {
        if (kept.has(entry.slot.id) || removedRef.current.has(entry.slot.id)) continue;
        await deleteSlot.mutateAsync(entry.slot.id);
        // The slot list may not have refetched when a failed save is retried.
        removedRef.current.add(entry.slot.id);
      }
      const edits = done.filter((value) => value.slotId);
      for (const value of [...edits, ...done.filter((row) => !row.slotId)]) {
        const existing = current.find((entry) => entry.slot.id === value.slotId);
        if (existing && isUnchanged(toValue(existing), value)) continue;
        const input = {
          section_id: sectionId,
          period_slot_id: savingCell.periodSlotId,
          weekday: savingCell.weekday,
          ...pickOf(value.subjectId),
          teacher_ids: value.teacherIds,
          recurrence: value.recurrence,
          recurrence_offset: value.recurrenceOffset,
          room_id: value.roomId,
          valid_from: today,
          valid_to: existing?.slot.valid_to ?? null,
          ...(done.length > 1 ? { parallel: true } : {}),
        };
        const result = value.slotId
          ? await updateSlot.mutateAsync({ slotId: value.slotId, input })
          : await createSlot.mutateAsync(input);
        // An edit of a running slot ends it and returns a new one: never delete the old id.
        if (value.slotId && value.slotId !== result.slot.id) removedRef.current.add(value.slotId);
        value.slotId = result.slot.id;
        found.push(...result.warnings);
        void assignSubjectTeachers(
          { classId: classId ?? '', sectionId, seq: ++latestSaveRef.current },
          value.newSubjectTeacherIds ?? [],
          value.subjectId,
          found,
        );
      }
      setWarnings(found);
      if (activeCellRef.current === savingCell) {
        setViolations([]);
        setActiveCell(null);
      }
      toast.success(t('builder.savedToast'));
    } catch (error) {
      handleSaveError(error, savingCell);
    }
    return done;
  }

  function handleSaveError(error: unknown, savingCell: ActiveCell) {
    const found = conflictViolations(error);
    if (found) {
      if (activeCellRef.current === savingCell) setViolations(found);
      return;
    }
    if (
      error instanceof ApiError &&
      error.details?.['code'] === 'SLOT_HAS_SUBSTITUTIONS_OR_REQUESTS'
    ) {
      toast.error(t('builder.slotInUseToast'));
      return;
    }
    toast.error(t('builder.saveErrorToast'));
  }

  function handleSave(value: CellPickerValue, newSubjectTeacherIds: string[]) {
    if (!activeCell || !routine) return;
    const savingCell = activeCell;
    const save = { classId: classId ?? '', sectionId, seq: ++latestSaveRef.current };
    const existing = activeCellSlot();
    const input = {
      section_id: sectionId,
      period_slot_id: activeCell.periodSlotId,
      weekday: activeCell.weekday,
      ...pickOf(value.subjectId),
      teacher_ids: value.teacherIds,
      recurrence: value.recurrence,
      recurrence_offset: value.recurrenceOffset,
      room_id: value.roomId,
      // An edit replaces the row from today on (the server closes the old one the day before, or
      // updates it in place when it starts today or later); a new slot starts today.
      valid_from: today,
      valid_to: existing?.slot.valid_to ?? null,
    };
    const mutation = existing
      ? updateSlot.mutateAsync({ slotId: existing.slot.id, input })
      : createSlot.mutateAsync(input);

    mutation
      .then((result) => {
        setWarnings(result.warnings);
        // The save landed either way — only the picker-bound state is
        // conditional on that picker still being the open one.
        if (activeCellRef.current === savingCell) {
          setViolations([]);
          setActiveCell(null);
        }
        toast.success(t('builder.savedToast'));
        // The period is saved first; a failed assignment never undoes it.
        void assignSubjectTeachers(save, newSubjectTeacherIds, value.subjectId, result.warnings);
      })
      .catch((error) => handleSaveError(error, savingCell));
  }

  async function assignSubjectTeachers(
    save: { classId: string; sectionId: string; seq: number },
    teacherIds: string[],
    subjectId: string,
    saved: ConstraintWarning[],
  ) {
    if (teacherIds.length === 0) return;
    const results = await Promise.allSettled(
      teacherIds.map((teacherId) =>
        assignTeacher.mutateAsync({
          classId: save.classId,
          sectionId: save.sectionId,
          teacher_id: teacherId,
          assignment_type: 'SUBJECT_TEACHER',
          subject_id: subjectId,
        }),
      ),
    );
    // 409 = already assigned, which is what we wanted.
    const failed = results.some(
      (r) =>
        r.status === 'rejected' && !(r.reason instanceof ApiError && r.reason.statusCode === 409),
    );
    // The cells' own warning markers come from the slot list.
    void slotsQuery.refetch();
    if (failed) toast.error(t('builder.assignErrorToast'));
    else if (latestSaveRef.current === save.seq && sectionIdRef.current === save.sectionId)
      setWarnings(saved.filter((w) => w.code !== 'TEACHER_NOT_ASSIGNED'));
  }

  function handleClearCell(weekday: number, periodSlotId: string) {
    const [entry, second] = cellSlots(weekday, periodSlotId);
    if (!entry) return;
    // Which class to remove is chosen in the dialog, never guessed.
    if (second) {
      setActiveCell({ weekday, periodSlotId });
      return;
    }
    deleteSlot.mutate(entry.slot.id, {
      onSuccess: () => {
        setViolations([]);
        toast.success(t('builder.clearedToast'));
      },
      // The global handler only toasts 403s and 5xx; any other failure
      // (404, 409 ROUTINE_SLOT_ALREADY_ENDED) would otherwise be silent.
      onError: (error) => {
        if (error instanceof ApiError && error.statusCode !== 403 && error.statusCode < 500) {
          toast.error(t('builder.clearErrorToast'));
        }
      },
    });
  }

  const activePeriod = activeCell
    ? periods.find((period) => period.id === activeCell.periodSlotId)
    : undefined;
  const filled = weekdays.flatMap((weekday) =>
    periods.filter((p) => cells[routineCellKey(weekday, p.id)]),
  ).length;
  const total = weekdays.length * periods.filter((period) => period.kind !== 'BREAK').length;
  const stateTone = { DRAFT: 'neutral', REVIEW: 'warning', PUBLISHED: 'success' } as const;

  const emptyCount = weekdays.flatMap((weekday) =>
    periods.filter((p) => p.kind === 'CLASS' && !cells[routineCellKey(weekday, p.id)]),
  ).length;

  return (
    <DetailShell
      name={sectionTitle}
      statusBadge={
        <StatusBadge
          tone={stateTone[routine.state]}
          label={t(`review.stateLabel.${routine.state}`)}
        />
      }
      facts={[
        {
          label: t('builder.studentsFact'),
          value: t('builder.studentsValue', {
            count: section.enrolled_count,
            formattedCount: formatNumber(section.enrolled_count, config),
          }),
        },
        {
          label: t('builder.filledFact'),
          value: t('builder.filledValue', {
            filled: formatNumber(filled, config),
            total: formatNumber(total, config),
          }),
        },
      ]}
      actions={[
        {
          id: 'review',
          helpId: 'academics.routineBuilder.action.review',
          label: t('builder.reviewAction'),
          icon: <SendIcon />,
          priority: 'secondary',
          onClick: () => void navigate({ to: '/routines/review' }),
        },
        {
          id: 'fill',
          helpId: 'academics.routineBuilder.action.fillAssist',
          label: t('builder.fillAssistAction'),
          icon: <WandSparklesIcon />,
          priority: 'primary',
          onClick: () => setFillAssistOpen(true),
        },
      ]}
    >
      <div className="flex flex-col gap-6">
        {/* [1047] Violations render inside the still-open CellPicker instead —
          see that component's own `violations` prop doc. This page-level
          list is warnings only: those only arrive on a *successful* save,
          after the dialog has already closed. */}
        <ConflictList violations={[]} warnings={warnings} />

        {highlight && sectionSlots.some((entry) => entry.slot.id === highlight) && (
          <p role="status" className="rounded-md bg-status-due-bg p-3 text-status-due-fg">
            {t('builder.changeNeeded', {
              name:
                teachersQuery.data?.find((tch) => tch.id === flaggedTeacher)?.user.full_name ?? '',
              context: flaggedTeacher ? 'teacher' : '',
            })}
          </p>
        )}

        <section className="space-y-3">
          <p className="hidden text-text-secondary md:block">{t('builder.keyboardHint')}</p>
          <div className="hidden md:block">
            <Card padded={false} className="overflow-hidden">
              <RoutineGrid
                weekdays={weekdays}
                weekdayLabels={weekdayLabels}
                periods={periods}
                cells={cells}
                onActivateCell={(weekday, periodSlotId) => setActiveCell({ weekday, periodSlotId })}
                onClearCell={handleClearCell}
                onTypeAhead={(weekday, periodSlotId, char) =>
                  setActiveCell({ weekday, periodSlotId, initialFilter: char })
                }
              />
            </Card>
          </div>
          <div className="md:hidden">
            <BuilderDayList
              weekdays={weekdays}
              weekdayLabels={weekdayLabels}
              periods={periods}
              cells={cells}
              onActivateCell={(weekday, periodSlotId) => setActiveCell({ weekday, periodSlotId })}
            />
          </div>
        </section>

        <WorkloadPanel
          routineId={routine.id}
          maxPeriodsPerTeacherPerDay={settingsQuery.data?.routine?.maxPeriodsPerTeacherPerDay}
        />

        {activeCell && (
          <CellPicker
            open
            sectionLabel={sectionTitle}
            sectionId={sectionId}
            timing={
              activePeriod && {
                routineId: routine.id,
                slotId: activeCellSlot()?.slot.id,
                periodSlotId: activePeriod.id,
                weekday: activeCell.weekday,
                startsAt: activePeriod.starts_at,
                endsAt: activePeriod.ends_at,
                sequence: activePeriod.sequence,
                validFrom: today,
                validTo: activeCellSlot()?.slot.valid_to ?? null,
              }
            }
            classId={classId}
            academicYearId={section.class.academic_year_id}
            groupName={section.group_name}
            onOpenChange={(open) => {
              if (!open) {
                setActiveCell(null);
                setViolations([]);
              }
            }}
            initialFilter={activeCell.initialFilter}
            {...(activePeriod
              ? {
                  dayLabel: weekdayLabels[activeCell.weekday],
                  periodLabel: t('agenda.periodLabel', {
                    sequence: formatNumber(activePeriod.sequence, config),
                  }),
                  timeLabel: formatTime(activePeriod.starts_at, config),
                }
              : {})}
            initialValue={activeCellSlot() ? toValue(activeCellSlot()!) : undefined}
            initialValues={cellSlots(activeCell.weekday, activeCell.periodSlotId).map(toValue)}
            onSaveAll={handleSaveAll}
            onSave={handleSave}
            saving={createSlot.isPending || updateSlot.isPending || deleteSlot.isPending}
            violations={violations}
          />
        )}

        <FillAssistDialog
          open={fillAssistOpen}
          onOpenChange={setFillAssistOpen}
          routineId={routine.id}
          sectionId={sectionId}
          weekdayLabels={weekdayLabels}
          emptyCount={periodSlotsQuery.isSuccess && slotsQuery.isSuccess ? emptyCount : null}
          onDone={() => setViolations([])}
        />
      </div>
    </DetailShell>
  );
}
