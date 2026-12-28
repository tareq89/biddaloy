/**
 * The routine is drawn per section: days down, periods across, with teacher and
 * subject filters kept in the URL.
 *
 * [21.9.1] D11: the review screen for the current academic year's
 * routine (`Routine`'s unique `(tenant_id, academic_year_id)` index means
 * there is at most one, so no PUBLISHED/REVIEW/DRAFT ranking is needed
 * once scoped to the year — same year-scoping `ResolveRoutineService`
 * already does server-side). No per-class routine picker exists yet,
 * same one-active-routine assumption `$sectionId.tsx` makes when it
 * can't find a section-scoped one.
 *
 * Three audiences share this page:
 * - `ROUTINE_MANAGE` holders (ADMIN) see every slot, the state controls
 *   (submit for review / withdraw / publish) and the change request queue.
 * - The academic coordinator (EXECUTIVE) reads every slot of a REVIEW or
 *   PUBLISHED routine, read-only; a DRAFT stays builder-only.
 * - Everyone sees every period once published (in review a teacher sees only
 *   their own). A teacher clicks one of their own to request a
 *   change on a published one — the server only accepts a change request
 *   against a `PUBLISHED` slot (`ChangeRequestsService.open`), so the
 *   action is hidden with an explanation otherwise, not just left to
 *   fail server-side.
 *
 * [31.4] The state is a `StatusBadge`; "who can see it" is a header fact.
 */
import { Permission, UserRole, workingWeekdays, teacherLabel } from '@biddaloy/shared';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Label,
  MultiCombobox,
  RoutineWeekTable,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  StatusBadge,
  toast,
  type DataTableColumn,
  HelpHint,
} from '@biddaloy/ui/components';
import {
  useAcademicYears,
  useCreateRoutine,
  useChangeRequests,
  useCopyRoutineYear,
  useActiveRole,
  useCurrentUserId,
  useHasPermission,
  useMyChangeRequests,
  usePeriodSlotLookup,
  useRoutines,
  useRoutineSlots,
  useSectionLookup,
  useAllSubjects,
  useAllTeachers,
  useCalendarSettings,
  usePeriodSlots,
  useSubmitForReview,
  useTeachers,
  useWithdrawRoutine,
  type RoutineChangeRequest,
} from '@biddaloy/ui/hooks';
import { useRegionConfig, useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { DetailShell, PageContainer, PageHeader, type PageAction } from '@biddaloy/ui/shells';
import { formatDate, formatNumber, formatTime, tenantTodayIso } from '@biddaloy/ui/utils';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import {
  ArrowLeftIcon,
  CalendarX2Icon,
  CopyIcon,
  GlobeIcon,
  SendIcon,
  Undo2Icon,
} from 'lucide-react';
import * as React from 'react';
import { z } from 'zod';

import { loadRouteNamespaces } from '../../../route-loaders';

import { ChangeRequestDialog } from './-change-request-dialog';
import { ChangeRequestList } from './-change-request-list';
import { PublishDialog } from './-publish-dialog';
import { subjectName } from './-subject-name';

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const ALL_SECTIONS = 'all';
const STATE_TONE = { DRAFT: 'neutral', REVIEW: 'warning', PUBLISHED: 'success' } as const;

const searchSchema = z.object({
  sectionId: z.string().uuid().optional().catch(undefined),
  teachers: z.array(z.string().uuid()).optional().catch(undefined),
  subjects: z.array(z.string().uuid()).optional().catch(undefined),
});

export const Route = createFileRoute('/_staff/routines/review')({
  validateSearch: searchSchema,
  loader: () => loadRouteNamespaces('routines', 'common'),
  component: RoutineReviewPage,
});

interface SlotRow {
  id: string;
  sectionId: string;
  sectionLabel: string;
  weekday: number;
  periodSlotId: string;
  dayLabel: string;
  periodLabel: string;
  start: string;
  subjectId: string;
  subject: string;
  teachers: string;
  teacherIds: string[];
  recurrence: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  /** Not ended: an edit closes the old row, which must not show in the grid. */
  current: boolean;
  /** Set when the period has not started yet. */
  startsOn: string | null;
}

function RoutineReviewPage() {
  const { t, i18n } = useTranslation('routines');
  const config = useRegionConfig();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const canManage = useHasPermission(Permission.ROUTINE_MANAGE);
  const currentUserId = useCurrentUserId();
  const role = useActiveRole();
  const isTeacher = role === UserRole.TEACHER;

  const academicYearsQuery = useAcademicYears({});
  const currentYear = academicYearsQuery.data?.data.find((year) => year.is_current);
  const currentYearId = currentYear?.id;
  const routinesQuery = useRoutines();
  const createRoutine = useCreateRoutine();
  const routine = routinesQuery.data?.find(
    (candidate) => candidate.academic_year_id === currentYearId,
  );
  const slotsQuery = useRoutineSlots(routine?.id);
  const changeRequestsQuery = useChangeRequests(
    canManage && routine?.state === 'PUBLISHED' ? routine.id : undefined,
  );
  const myRequestsQuery = useMyChangeRequests(
    isTeacher && routine?.state === 'PUBLISHED' ? routine.id : undefined,
  );
  const subjectsQuery = useAllSubjects({}, { includePrograms: true });
  const teachersQuery = useAllTeachers();
  const ownTeacherQuery = useTeachers(
    currentUserId ? { user_id: currentUserId, limit: 1 } : { limit: 1 },
  );
  const periodLookupQuery = usePeriodSlotLookup();
  const sectionLookupQuery = useSectionLookup();

  const submitForReview = useSubmitForReview(routine?.id ?? '');
  const withdraw = useWithdrawRoutine(routine?.id ?? '');
  const copyYear = useCopyRoutineYear(routine?.id ?? '');
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [changeRequestSlotId, setChangeRequestSlotId] = React.useState<string | null>(null);
  const [copyYearOpen, setCopyYearOpen] = React.useState(false);
  const [targetAcademicYearId, setTargetAcademicYearId] = React.useState('');
  const calendarQuery = useCalendarSettings();
  const tenantConfig = useTenantRegionConfig();

  const title = t('review.title');
  const backAction: PageAction = {
    id: 'back',
    label: canManage ? t('review.backAction') : t('review.backToMineAction'),
    icon: <ArrowLeftIcon />,
    priority: 'secondary',
    // The class routine list is admin-only; everyone else goes to their own routine.
    onClick: () => void navigate({ to: canManage ? '/routines' : '/routines/my' }),
  };

  if (
    routinesQuery.isPending ||
    academicYearsQuery.isPending ||
    sectionLookupQuery.isPending ||
    calendarQuery.isPending
  ) {
    return (
      <PageContainer>
        <div aria-busy="true" className="flex flex-col gap-4">
          <span className="sr-only">{t('review.loading')}</span>
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="h-5 w-1/2" />
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      </PageContainer>
    );
  }

  if (
    routinesQuery.isError ||
    academicYearsQuery.isError ||
    sectionLookupQuery.isError ||
    calendarQuery.isError
  ) {
    return (
      <PageContainer>
        <PageHeader title={title} actions={[backAction]} />
        <ErrorState
          message={t('review.error.message')}
          retryLabel={t('review.error.retry')}
          onRetry={() => {
            void routinesQuery.refetch();
            void academicYearsQuery.refetch();
            void sectionLookupQuery.refetch();
            void calendarQuery.refetch();
          }}
        />
      </PageContainer>
    );
  }

  if (!routine) {
    return (
      <PageContainer>
        <PageHeader title={title} actions={[backAction]} />
        <EmptyState
          icon={<CalendarX2Icon aria-hidden="true" />}
          title={t('review.noRoutineTitle')}
          explanation={t('review.noRoutineExplanation')}
          {...(canManage && currentYear
            ? {
                action: {
                  label: t('review.createRoutineAction'),
                  onClick: () => {
                    if (createRoutine.isPending) return; // a double click must not POST twice
                    createRoutine.mutate(
                      {
                        academic_year_id: currentYear.id,
                        name: t('builder.createRoutineName', { year: currentYear.name }),
                      },
                      {
                        onSuccess: () => toast.success(t('builder.createRoutineToast')),
                        onError: () => toast.error(t('builder.createRoutineError')),
                      },
                    );
                  },
                },
              }
            : {})}
        />
      </PageContainer>
    );
  }

  const ownTeacher = ownTeacherQuery.data?.data.find(
    (teacher) => teacher.user.id === currentUserId,
  );

  // The school's own day: a teacher cannot read the settings behind `tenantConfig`.
  const today = tenantTodayIso({
    ...tenantConfig,
    timezone: calendarQuery.data.timezone,
  });
  const rows: SlotRow[] = (slotsQuery.data ?? []).map((entry) => {
    const period = periodLookupQuery.data?.[entry.slot.period_slot_id];
    const section = sectionLookupQuery.data?.[entry.slot.section_id];
    const names = entry.teacher_ids
      .map((id) => {
        const teacher = teachersQuery.data?.find((row) => row.id === id);
        return teacher
          ? teacherLabel(
              teacher.user.full_name,
              teacher.short_name,
              calendarQuery.data?.teacherNameDisplay,
            )
          : undefined;
      })
      .filter((name): name is string => Boolean(name));
    return {
      id: entry.slot.id,
      sectionId: entry.slot.section_id,
      sectionLabel: section
        ? t('review.slots.sectionName', {
            className: section.className,
            sectionName: section.sectionName,
          })
        : '—',
      weekday: entry.slot.weekday,
      periodSlotId: entry.slot.period_slot_id,
      dayLabel: t(`grid.weekday.${WEEKDAY_KEYS[entry.slot.weekday]}`),
      periodLabel: period
        ? t('agenda.periodLabel', { sequence: formatNumber(period.sequence, config) })
        : '—',
      start: period ? formatTime(period.starts_at, config) : '—',
      subjectId: entry.slot.subject_id,
      subject: subjectName(
        subjectsQuery.data?.find((subject) => subject.id === entry.slot.subject_id),
        i18n.language,
      ),
      teachers: names.join(', ') || '—',
      teacherIds: entry.teacher_ids,
      recurrence: entry.slot.recurrence,
      current: entry.slot.valid_to === null || entry.slot.valid_to >= today,
      startsOn: entry.slot.valid_from > today ? entry.slot.valid_from : null,
    };
  });

  const weekdays = workingWeekdays(calendarQuery.data.weeklyOffDays);
  const currentRows = rows.filter((row) => row.current && weekdays.includes(row.weekday));
  const sectionOptions = [
    ...new Map(currentRows.map((row) => [row.sectionId, row.sectionLabel] as const)),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const teacherOptions = [...new Set(currentRows.flatMap((row) => row.teacherIds))].map((id) => ({
    value: id,
    label: teachersQuery.data?.find((teacher) => teacher.id === id)?.user.full_name ?? '—',
  }));
  const subjectOptions = [
    ...new Map(currentRows.map((row) => [row.subjectId, row.subject] as const)),
  ].map(([value, label]) => ({ value, label }));
  const pickedTeachers = search.teachers ?? [];
  const pickedSubjects = search.subjects ?? [];
  // Choices within one filter add up; the filters together narrow.
  const visibleRows = currentRows.filter(
    (row) =>
      (!search.sectionId || row.sectionId === search.sectionId) &&
      (pickedTeachers.length === 0 || row.teacherIds.some((id) => pickedTeachers.includes(id))) &&
      (pickedSubjects.length === 0 || pickedSubjects.includes(row.subjectId)),
  );
  const visibleSections = sectionOptions.filter(([id]) =>
    visibleRows.some((row) => row.sectionId === id),
  );
  const setFilter = (patch: Partial<z.infer<typeof searchSchema>>) =>
    void navigate({ to: '.', search: { ...search, ...patch }, replace: true });

  const rowById = new Map(rows.map((row) => [row.id, row]));
  const describeSlot = (slotId: string) => {
    const row = rowById.get(slotId);
    return row
      ? {
          when: t('changeRequestList.slotWhen', { day: row.dayLabel, period: row.periodLabel }),
          what: t('changeRequestList.slotWhat', { time: row.start, subject: row.subject }),
          section: row.sectionLabel,
        }
      : { when: '—', what: '—', section: '—' };
  };

  const published = routine.state === 'PUBLISHED';
  const openRequests = (changeRequestsQuery.data ?? []).filter(
    (request) => request.state === 'OPEN',
  );

  function handleSubmitForReview() {
    submitForReview.mutate(undefined, {
      onSuccess: () => toast.success(t('review.stateChangedToast')),
      onError: () => toast.error(t('review.stateChangeErrorToast')),
    });
  }

  function handleWithdraw() {
    withdraw.mutate(undefined, {
      onSuccess: () => toast.success(t('review.stateChangedToast')),
      onError: () => toast.error(t('review.stateChangeErrorToast')),
    });
  }

  const actions: PageAction[] = [
    backAction,
    ...(canManage
      ? ([
          {
            id: 'copy',
            label: t('review.copyYearAction'),
            icon: <CopyIcon />,
            priority: published ? 'secondary' : 'tertiary',
            onClick: () => setCopyYearOpen(true),
          },
          ...(routine.state === 'DRAFT'
            ? [
                {
                  id: 'submit',
                  helpId: 'academics.routineReview.action.submitForReview',
                  label: t('review.submitForReviewAction'),
                  icon: <SendIcon />,
                  priority: 'primary' as const,
                  busy: submitForReview.isPending,
                  onClick: handleSubmitForReview,
                },
              ]
            : []),
          ...(routine.state === 'REVIEW'
            ? [
                {
                  id: 'withdraw',
                  label: t('review.withdrawAction'),
                  icon: <Undo2Icon />,
                  priority: 'secondary' as const,
                  busy: withdraw.isPending,
                  onClick: handleWithdraw,
                },
                {
                  id: 'publish',
                  helpId: 'academics.routineReview.action.publish',
                  label: t('review.publishAction'),
                  icon: <GlobeIcon />,
                  priority: 'primary' as const,
                  onClick: () => setPublishOpen(true),
                },
              ]
            : []),
        ] satisfies PageAction[])
      : []),
  ];

  const REQUEST_TONE = { OPEN: 'warning', ACCEPTED: 'success', REJECTED: 'neutral' } as const;
  const myRequestColumns: DataTableColumn<RoutineChangeRequest>[] = [
    {
      id: 'period',
      header: t('changeRequestList.periodColumn'),
      card: 'title',
      accessorFn: (request) => {
        const slot = describeSlot(request.routine_slot_id);
        return (
          <>
            <span className="font-medium">{slot.when}</span>
            <span className="block text-caption text-text-secondary">{slot.what}</span>
          </>
        );
      },
    },
    {
      id: 'note',
      header: t('changeRequestList.noteColumn'),
      card: 'field',
      accessorFn: (request) => request.note,
    },
    {
      id: 'status',
      header: t('myChangeRequests.statusColumn'),
      card: 'field',
      accessorFn: (request) => (
        <StatusBadge
          tone={REQUEST_TONE[request.state]}
          label={t(`myChangeRequests.state.${request.state}`)}
        />
      ),
    },
    {
      id: 'reply',
      header: t('myChangeRequests.replyColumn'),
      card: 'field',
      accessorFn: (request) => request.resolution_note || '—',
    },
    {
      id: 'date',
      header: t('myChangeRequests.dateColumn'),
      card: 'field',
      accessorFn: (request) => formatDate(request.created_at, config),
    },
  ];

  // While in review the server sends a teacher only their own periods.
  const ownOnly = !canManage && role !== UserRole.EXECUTIVE && routine.state === 'REVIEW';
  // The server returns nothing to anyone but the builders while it is a draft.
  const draftHidden = !canManage && routine.state === 'DRAFT';

  return (
    <>
      <DetailShell
        name={title}
        statusBadge={
          <StatusBadge
            tone={STATE_TONE[routine.state]}
            label={t(`review.stateLabel.${routine.state}`)}
          />
        }
        facts={[
          ...(currentYear ? [{ label: t('review.facts.year'), value: currentYear.name }] : []),
          {
            label: t('review.facts.periods'),
            value: t('review.facts.periodsValue', {
              count: formatNumber(visibleRows.length, config),
            }),
          },
          ...(canManage && published && changeRequestsQuery.data
            ? [
                {
                  label: t('review.facts.openRequests'),
                  value: t('review.facts.openRequestsValue', {
                    count: formatNumber(openRequests.length, config),
                  }),
                },
              ]
            : []),
        ]}
        actions={actions}
      >
        <div className="flex flex-col gap-6">
          {canManage && published && (
            <section className="space-y-3">
              <div>
                <h2 className="text-h2">{t('changeRequestList.title')}</h2>
                <p className="mt-1 text-text-secondary">
                  {t('changeRequestList.acceptDoesNotEditExplanation')}
                </p>
              </div>
              {changeRequestsQuery.isError ? (
                <ErrorState
                  message={t('changeRequestList.loadError')}
                  retryLabel={t('review.error.retry')}
                  onRetry={() => void changeRequestsQuery.refetch()}
                />
              ) : changeRequestsQuery.isPending ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <ChangeRequestList
                  requests={changeRequestsQuery.data}
                  routineId={routine.id}
                  describeSlot={describeSlot}
                  requesterLabel={(userId) =>
                    teachersQuery.data?.find((teacher) => teacher.user.id === userId)?.user
                      .full_name ?? '—'
                  }
                />
              )}
            </section>
          )}

          {isTeacher && published && (
            <section className="space-y-3">
              <div>
                <h2 className="text-h2">{t('myChangeRequests.title')}</h2>
                <p className="mt-1 text-text-secondary">{t('myChangeRequests.caption')}</p>
              </div>
              {myRequestsQuery.isError ? (
                <ErrorState
                  message={t('changeRequestList.loadError')}
                  retryLabel={t('review.error.retry')}
                  onRetry={() => void myRequestsQuery.refetch()}
                />
              ) : (
                <DataTable
                  tableId="routine-my-change-requests"
                  caption={t('myChangeRequests.caption')}
                  columns={myRequestColumns}
                  data={myRequestsQuery.data ?? []}
                  getRowId={(request) => request.id}
                  sorting={null}
                  onSortingChange={() => {}}
                  paginated={false}
                  totalCount={myRequestsQuery.data?.length ?? 0}
                  loading={myRequestsQuery.isPending}
                  emptyState={{
                    title: t('myChangeRequests.title'),
                    explanation: t('myChangeRequests.empty'),
                  }}
                />
              )}
            </section>
          )}

          <section className="space-y-3">
            <div>
              <h2 className="text-h2">
                {ownOnly ? t('review.slots.titleOwn') : t('review.slots.title')}
              </h2>
              <p className="mt-1 text-text-secondary">
                {ownOnly ? t('review.slots.subtitleOwn') : t('review.slots.subtitle')}
              </p>
            </div>

            {isTeacher && !published && (
              <p className="text-text-secondary">{t('review.requestChangeDisabledExplanation')}</p>
            )}

            {draftHidden ? (
              <EmptyState
                icon={<CalendarX2Icon aria-hidden="true" />}
                title={t('review.draftHiddenTitle')}
                explanation={t('review.draftHiddenExplanation')}
              />
            ) : slotsQuery.isError ? (
              <ErrorState
                message={t('review.error.message')}
                retryLabel={t('review.error.retry')}
                onRetry={() => void slotsQuery.refetch()}
              />
            ) : slotsQuery.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : currentRows.length === 0 ? (
              <EmptyState
                icon={<CalendarX2Icon aria-hidden="true" />}
                title={t('review.emptyTitle')}
                explanation={t('review.emptyExplanation')}
                {...(canManage
                  ? {
                      action: {
                        label: t('review.openClassRoutine'),
                        onClick: () => void navigate({ to: '/routines' }),
                      },
                    }
                  : {})}
              />
            ) : (
              <>
                <div className="grid gap-3 md:grid-cols-3 md:items-end">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="review-section-filter">{t('review.slots.sectionFilter')}</Label>
                    <Select
                      value={search.sectionId ?? ALL_SECTIONS}
                      onValueChange={(value) =>
                        setFilter({ sectionId: value === ALL_SECTIONS ? undefined : value })
                      }
                    >
                      <SelectTrigger id="review-section-filter" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL_SECTIONS}>
                          {t('review.slots.allSections')}
                        </SelectItem>
                        {sectionOptions.map(([id, label]) => (
                          <SelectItem key={id} value={id}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="review-teacher-filter">{t('review.slots.teacherFilter')}</Label>
                    <MultiCombobox
                      id="review-teacher-filter"
                      aria-label={t('review.slots.teacherFilter')}
                      options={teacherOptions}
                      value={pickedTeachers}
                      onValueChange={(teachers) =>
                        setFilter({ teachers: teachers.length ? teachers : undefined })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="review-subject-filter">{t('review.slots.subjectFilter')}</Label>
                    <MultiCombobox
                      id="review-subject-filter"
                      aria-label={t('review.slots.subjectFilter')}
                      options={subjectOptions}
                      value={pickedSubjects}
                      onValueChange={(subjects) =>
                        setFilter({ subjects: subjects.length ? subjects : undefined })
                      }
                    />
                  </div>
                </div>

                {visibleSections.length === 0 && (
                  <p className="text-text-secondary">{t('review.slots.noMatch')}</p>
                )}
                {visibleSections.map(([sectionId, label]) => (
                  <SectionWeek
                    key={sectionId}
                    label={label}
                    shiftId={sectionLookupQuery.data?.[sectionId]?.shiftId ?? undefined}
                    sectionPeriodIds={currentRows
                      .filter((row) => row.sectionId === sectionId)
                      .map((row) => row.periodSlotId)}
                    periodLookup={periodLookupQuery.isError ? {} : periodLookupQuery.data}
                    weekdays={weekdays}
                    rows={visibleRows.filter((row) => row.sectionId === sectionId)}
                    {...(isTeacher && published && ownTeacher
                      ? { ownTeacherId: ownTeacher.id, onRequestChange: setChangeRequestSlotId }
                      : {})}
                  />
                ))}
              </>
            )}
          </section>
        </div>
      </DetailShell>

      {changeRequestSlotId && (
        <ChangeRequestDialog
          open
          onOpenChange={(open) => !open && setChangeRequestSlotId(null)}
          routineId={routine.id}
          slotId={changeRequestSlotId}
          slotLabel={(() => {
            const row = rowById.get(changeRequestSlotId);
            return row ? `${row.dayLabel} · ${row.periodLabel} · ${row.subject}` : undefined;
          })()}
          onDone={() => setChangeRequestSlotId(null)}
        />
      )}

      <PublishDialog open={publishOpen} onOpenChange={setPublishOpen} routineId={routine.id} />

      <Dialog open={copyYearOpen} onOpenChange={setCopyYearOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <div className="flex items-center gap-1">
              <DialogTitle>{t('review.copyYearDialogTitle')}</DialogTitle>
              <HelpHint helpId="academics.routineReview.action.copyYear" />
            </div>
            <DialogDescription>{t('review.copyYearDialogExplanation')}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-1">
            <Label htmlFor="review-copy-target">{t('review.copyYearTargetLabel')}</Label>
            <Select value={targetAcademicYearId} onValueChange={setTargetAcademicYearId}>
              <SelectTrigger id="review-copy-target" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(academicYearsQuery.data?.data ?? [])
                  .filter((year) => year.id !== currentYearId)
                  .map((year) => (
                    <SelectItem key={year.id} value={year.id}>
                      {year.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCopyYearOpen(false)}>
              {t('review.copyYearCancel')}
            </Button>
            <Button
              type="button"
              disabled={!targetAcademicYearId}
              loading={copyYear.isPending}
              onClick={() =>
                copyYear.mutate(
                  { target_academic_year_id: targetAcademicYearId },
                  {
                    onSuccess: (result) => {
                      toast.success(
                        t('review.copyYearSuccessToast', { count: result.skipped_slot_count }),
                      );
                      setCopyYearOpen(false);
                    },
                    onError: () => toast.error(t('review.copyYearErrorToast')),
                  },
                )
              }
            >
              {t('review.copyYearConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SectionWeek({
  label,
  shiftId,
  sectionPeriodIds,
  periodLookup,
  weekdays,
  rows,
  ownTeacherId,
  onRequestChange,
}: {
  label: string;
  shiftId: string | undefined;
  /** Every period this section has a class in, filtered out or not. */
  sectionPeriodIds: string[];
  periodLookup: ReturnType<typeof usePeriodSlotLookup>['data'];
  weekdays: number[];
  rows: SlotRow[];
  ownTeacherId?: string;
  onRequestChange?: (slotId: string) => void;
}) {
  const { t } = useTranslation('routines');
  const config = useRegionConfig();
  const periodsQuery = usePeriodSlots(shiftId);

  if (periodsQuery.isError) {
    return (
      <ErrorState
        message={t('review.error.message')}
        retryLabel={t('review.error.retry')}
        onRetry={() => void periodsQuery.refetch()}
      />
    );
  }
  if ((shiftId && !periodsQuery.data) || !periodLookup) return <Skeleton className="h-40 w-full" />;

  // Saved periods outlive a change of the class's shift, so their columns are added back.
  const own = periodsQuery.data ?? [];
  const extra = [...new Set(sectionPeriodIds)].flatMap((id) => {
    const period = own.some((p) => p.id === id) ? undefined : periodLookup[id];
    return period ? [{ ...period, id }] : [];
  });
  const periods = [...own, ...extra].sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  return (
    <RoutineWeekTable
      caption={label}
      weekdays={weekdays}
      weekdayLabels={Object.fromEntries(
        weekdays.map((day) => [day, t(`grid.weekday.${WEEKDAY_KEYS[day]!}`)]),
      )}
      periods={periods}
      renderCell={(day, periodId) =>
        rows
          .filter((row) => row.weekday === day && row.periodSlotId === periodId)
          .map((row) => {
            const body = (
              <>
                <span className="font-medium">{row.subject}</span>
                <span className="text-caption text-text-secondary">{row.teachers}</span>
                {row.startsOn && (
                  <span className="text-caption">
                    {t('review.slots.startsOn', { date: formatDate(row.startsOn, config) })}
                  </span>
                )}
                {row.recurrence !== 'WEEKLY' && (
                  <span className="text-caption">{t(`grid.recurrence.${row.recurrence}`)}</span>
                )}
              </>
            );
            const box =
              'flex w-full flex-col items-start gap-0.5 rounded-md border border-border-subtle bg-surface px-2 py-1.5 text-start';
            return onRequestChange && ownTeacherId && row.teacherIds.includes(ownTeacherId) ? (
              <button
                key={row.id}
                type="button"
                aria-label={`${t('review.requestChangeAction')}: ${row.dayLabel} · ${row.periodLabel} · ${row.subject}`}
                className={`${box} hover:border-primary`}
                onClick={() => onRequestChange(row.id)}
              >
                {body}
              </button>
            ) : (
              <div key={row.id} className={box}>
                {body}
              </div>
            );
          })
      }
    />
  );
}
