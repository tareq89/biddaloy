/**
 * [21.8.1] Opened on `Enter`/type-ahead over a grid cell. Every choice is a
 * click-to-toggle list (`-option-list.tsx`). Teachers show after a subject is
 * picked: this section's subject teachers first, the first free one
 * pre-selected on a new period. Busy teachers and occupied rooms are disabled
 * with the reason (`-availability.ts`).
 */
import {
  Permission,
  dateRangesOverlap,
  recurrenceIntersects,
  teacherLabel,
} from '@biddaloy/shared';
import { getActiveTenant } from '@biddaloy/ui/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorState,
  HelpHint,
} from '@biddaloy/ui/components';
import {
  useAllSubjects,
  useAllTeachers,
  useClassSubjects,
  useHasPermission,
  usePeriodSlotLookup,
  usePrograms,
  useRooms,
  useRoutineSlots,
  useSchoolSettings,
  useSectionLookup,
  useSectionTeachers,
  type ConstraintViolation,
  type SlotRecurrenceValue,
} from '@biddaloy/ui/hooks';
import { useRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { formatNumber } from '@biddaloy/ui/utils';
import { PlusIcon, XIcon } from 'lucide-react';
import * as React from 'react';

import { roomHolder, teacherState, type BookedSlot, type Candidate } from './-availability';
import { ConflictList } from './-conflict-list';
import { OptionList, type Option } from './-option-list';
import { subjectName } from './-subject-name';

/** Where the edited cell sits in time; availability is worked out against it. */
export interface CellTiming {
  routineId: string;
  /** The slot being edited, so it never blocks itself. */
  slotId?: string | undefined;
  weekday: number;
  periodSlotId?: string | undefined;
  startsAt: string;
  endsAt: string;
  sequence: number;
  validFrom: string;
  validTo: string | null;
}

export interface CellPickerValue {
  /** Set by the multi-tab save: teachers to make this subject's teacher. */
  newSubjectTeacherIds?: string[];
  subjectId: string;
  teacherIds: string[];
  recurrence: SlotRecurrenceValue;
  recurrenceOffset: number;
  /** Optional room; `null` means none. */
  roomId: string | null;
  /** The saved row behind this tab; absent for a tab not saved yet. */
  slotId?: string | undefined;
}

/** A tab of the dialog: one class of the period. */
type Draft = Omit<CellPickerValue, 'teacherIds' | 'slotId'> & {
  key: number;
  slotId?: string | undefined;
  /** `null` = untouched, so the default can follow data that loads late. */
  teacherIds: string[] | null;
};

/** Option id of a program that has never been scheduled (no hidden subject yet). */
export const PROGRAM_OPTION_PREFIX = 'program:';

function toDrafts(values: (CellPickerValue | undefined)[]): Draft[] {
  return values.map((value, key) => ({
    key,
    slotId: value?.slotId,
    subjectId: value?.subjectId ?? '',
    teacherIds: value?.teacherIds ?? null,
    recurrence: value?.recurrence ?? 'WEEKLY',
    recurrenceOffset: value?.recurrenceOffset ?? 0,
    roomId: value?.roomId ?? null,
  }));
}

export interface CellPickerProps {
  /** The section being edited: shown in the header, and its class and group
   * decide which subjects are offered. */
  sectionLabel: string;
  sectionId: string;
  timing?: CellTiming | undefined;
  classId: string;
  academicYearId: string;
  groupName?: string | null | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Existing cell's values when editing, otherwise `undefined` for a
   * fresh empty cell. */
  initialValue?: CellPickerValue | undefined;
  /** Every class of the period when it holds more than one. */
  initialValues?: CellPickerValue[] | undefined;
  /** Save of a period with more than one tab (or one that had more). Resolves
   * with the tabs as saved, so a retry does not create a class twice. */
  onSaveAll?: ((values: CellPickerValue[]) => Promise<CellPickerValue[]>) | undefined;
  /** [D1 companion] The type-ahead character that opened this picker, if
   * any — pre-filters the subject list to names starting with it. */
  initialFilter?: string | undefined;
  /** `newSubjectTeacherIds`: picked teachers who are not yet this subject's
   * teacher here and should be made so. */
  onSave: (value: CellPickerValue, newSubjectTeacherIds: string[]) => void;
  saving?: boolean;
  /** [1047] The save's 409 conflict violations, if any. Rendered inside
   * this dialog rather than on the page behind it — a `role="alert"`
   * behind an open Radix dialog is `aria-hidden` along with the rest of
   * the page, unreachable to the test and to a screen reader alike. Also
   * keeps the user's in-progress subject/teacher picks intact so they can
   * fix and retry without reopening the picker. */
  violations?: ConstraintViolation[];
  /** Name the cell in the description ("Mon · Period 3 · 9:20 AM"); all
   * three or the generic description is used. */
  dayLabel?: string | undefined;
  periodLabel?: string | undefined;
  timeLabel?: string | undefined;
}

/** Exactly what the server accepts (`routine-slots.dto.ts`): BIWEEKLY 0|1,
 * MONTHLY the 1st-5th occurrence or -1 for the last. */
const BIWEEKLY_OFFSETS = [0, 1];
const MONTHLY_OFFSETS = [1, 2, 3, 4, 5, -1];

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

const RECURRENCE_LABEL = {
  WEEKLY: 'cellPicker.recurrenceWeekly',
  BIWEEKLY: 'cellPicker.recurrenceBiweekly',
  MONTHLY: 'cellPicker.recurrenceMonthly',
} as const;

export function CellPicker({
  sectionLabel,
  sectionId,
  timing,
  classId,
  academicYearId,
  groupName,
  open,
  onOpenChange,
  initialValue,
  initialValues,
  onSaveAll,
  initialFilter,
  onSave,
  saving = false,
  violations = [],
  dayLabel,
  periodLabel,
  timeLabel,
}: CellPickerProps) {
  const { t, i18n } = useTranslation('routines');
  const config = useRegionConfig();
  const canAssign = useHasPermission(Permission.CLASS_MANAGE);
  const subjectsQuery = useClassSubjects(classId, academicYearId);
  const allSubjectsQuery = useAllSubjects({}, { includePrograms: true });
  const teachersQuery = useAllTeachers();
  const sectionTeachersQuery = useSectionTeachers(classId, sectionId);
  const roomsQuery = useRooms();
  const slotsQuery = useRoutineSlots(timing?.routineId);
  const periodLookup = usePeriodSlotLookup();
  const sectionLookup = useSectionLookup();
  const settingsQuery = useSchoolSettings(getActiveTenant() ?? '');

  const programsQuery = usePrograms();

  const seed = () => (initialValues?.length ? toDrafts(initialValues) : toDrafts([initialValue]));
  const [drafts, setDrafts] = React.useState<Draft[]>(seed);
  const [activeKey, setActiveKey] = React.useState(0);
  const [subjectFilter, setSubjectFilter] = React.useState(initialFilter ?? '');
  const [teacherFilter, setTeacherFilter] = React.useState('');
  const [roomFilter, setRoomFilter] = React.useState('');

  const draft = drafts.find((row) => row.key === activeKey) ?? drafts[0]!;
  const { subjectId, recurrence, recurrenceOffset } = draft;
  const pickedTeachers = draft.teacherIds;
  const pickedRoom = draft.roomId;
  // What the tab held when the dialog opened, for the teacher default.
  const opened = (initialValues ?? (initialValue ? [initialValue] : []))[draft.key];
  function patch(change: Partial<Draft>) {
    setDrafts((rows) => rows.map((row) => (row.key === draft.key ? { ...row, ...change } : row)));
  }

  React.useEffect(() => {
    if (!open) return;
    setSubjectFilter(initialFilter ?? '');
    setTeacherFilter('');
    setRoomFilter('');
    setDrafts(seed());
    setActiveKey(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reseed only on open, not every keystroke
  }, [open]);

  const candidate: Candidate | undefined = timing && {
    id: opened ? (draft.slotId ?? timing.slotId) : draft.slotId,
    weekday: timing.weekday,
    starts_at: timing.startsAt,
    ends_at: timing.endsAt,
    period_sequence: timing.sequence,
    recurrence,
    recurrence_offset: recurrenceOffset,
    valid_from: timing.validFrom,
    valid_to: timing.validTo,
  };
  const programSubjects = new Map(
    (allSubjectsQuery.data ?? []).flatMap((subject) =>
      subject.program_id ? [[subject.program_id, subject.id] as const] : [],
    ),
  );
  const programSubjectIds = new Set(programSubjects.values());
  const isProgram = (id: string) =>
    id.startsWith(PROGRAM_OPTION_PREFIX) || programSubjectIds.has(id);
  // This period's own saved rows are represented by the tabs, not by the list.
  const ownSlotIds = new Set(
    [...(initialValues ?? []), ...drafts, { slotId: timing?.slotId }].map((row) => row.slotId),
  );
  const saved: BookedSlot[] = (slotsQuery.data ?? []).flatMap(({ slot, teacher_ids }) => {
    if (ownSlotIds.has(slot.id)) return [];
    // Several sections may attend one program together.
    if (
      isProgram(subjectId) &&
      slot.subject_id === subjectId &&
      slot.section_id !== sectionId &&
      slot.period_slot_id === timing?.periodSlotId &&
      (slot.room_id ?? null) === (roomId ?? null) &&
      teacher_ids.length === (teacherIds?.length ?? teacher_ids.length) &&
      (teacherIds ?? []).every((id) => teacher_ids.includes(id))
    ) {
      return [];
    }
    const period = periodLookup.data?.[slot.period_slot_id];
    if (!period) return [];
    return [
      {
        ...slot,
        starts_at: period.starts_at,
        ends_at: period.ends_at,
        period_sequence: period.sequence,
        room_id: slot.room_id ?? null,
        teacher_ids,
      },
    ];
  });
  const otherTabs: BookedSlot[] = !timing
    ? []
    : drafts
        .filter((row) => row.key !== draft.key)
        .map((row) => ({
          id: `tab-${row.key}`,
          section_id: sectionId,
          subject_id: row.subjectId,
          weekday: timing.weekday,
          starts_at: timing.startsAt,
          ends_at: timing.endsAt,
          period_sequence: timing.sequence,
          recurrence: row.recurrence,
          recurrence_offset: row.recurrenceOffset,
          valid_from: timing.validFrom,
          valid_to: timing.validTo,
          room_id: row.roomId,
          teacher_ids: row.teacherIds ?? [],
        }));
  const booked = [...saved, ...otherTabs];

  // The same subject cannot sit twice in one period in the same week.
  const takenSubjects = new Set(
    candidate
      ? otherTabs
          .filter(
            (row) => recurrenceIntersects(candidate, row) && dateRangesOverlap(candidate, row),
          )
          .map((row) => row.subject_id)
      : [],
  );

  function place(slot: BookedSlot) {
    const section = sectionLookup.data?.[slot.section_id];
    return {
      section: section ? `${section.className} ${section.sectionName}` : '—',
      subject: subjectName(
        allSubjectsQuery.data?.find((subject) => subject.id === slot.subject_id),
        i18n.language,
      ),
      day: t(`grid.weekday.${WEEKDAY_KEYS[slot.weekday]!}`),
      period: t('agenda.periodLabel', { sequence: formatNumber(slot.period_sequence, config) }),
    };
  }

  function slotLink(slot: BookedSlot, teacherId?: string) {
    if (slot.id.startsWith('tab-')) return undefined;
    const section = sectionLookup.data?.[slot.section_id];
    if (!section) return undefined;
    const params = new URLSearchParams({ classId: section.classId, highlight: slot.id });
    if (teacherId) params.set('teacher', teacherId);
    return {
      href: `${import.meta.env.BASE_URL}routines/${slot.section_id}?${params.toString()}`,
      label: t('cellPicker.openPeriod'),
    };
  }

  const subjectQuery = subjectFilter.trim().toLowerCase();
  // A group-specific subject is offered only to that group's sections.
  const offered = (subjectsQuery.data ?? [])
    .filter((row) => !row.group_name || !groupName || row.group_name === groupName)
    .map((row) => row.subject)
    .sort((a, b) =>
      subjectName(a, i18n.language).localeCompare(subjectName(b, i18n.language), i18n.language),
    );
  const subjectOptions = offered
    .filter(
      (subject) =>
        subject.name_en.toLowerCase().startsWith(subjectQuery) ||
        (subject.name_bn ?? '').toLowerCase().startsWith(subjectQuery),
    )
    .map((subject) => ({ id: subject.id, label: subjectName(subject, i18n.language) }));
  const programOptions = (programsQuery.data ?? [])
    .filter((program) => program.is_active && program.name.toLowerCase().includes(subjectQuery))
    .map((program) => ({
      id: programSubjects.get(program.id) ?? `${PROGRAM_OPTION_PREFIX}${program.id}`,
      label: t('cellPicker.programOption', { name: program.name }),
    }));
  const pickOptions: Option[] = [...subjectOptions, ...programOptions].map((option) =>
    takenSubjects.has(option.id)
      ? { ...option, disabled: true, note: t('cellPicker.subjectInOtherTab') }
      : option,
  );

  const subjectTeacherIds = new Set(
    (sectionTeachersQuery.data ?? [])
      .filter((a) => a.assignment_type === 'SUBJECT_TEACHER' && a.subject_id === subjectId)
      .map((a) => a.teacher_id),
  );
  const teacherRows = (teachersQuery.data ?? []).map((teacher) => ({
    id: teacher.id,
    name: teacher.user.full_name,
    isSubjectTeacher: subjectTeacherIds.has(teacher.id),
    state: candidate
      ? teacherState(teacher.id, candidate, booked, settingsQuery.data?.routine ?? {})
      : ({ kind: 'free' } as const),
  }));
  const blockedTeachers = new Set(
    teacherRows
      .filter((row) => row.state.kind === 'busy' || row.state.kind === 'dailyLimit')
      .map((row) => row.id),
  );
  const isSavedSubject = opened !== undefined && subjectId === opened.subjectId;
  const firstFree = teacherRows.find((row) => row.isSubjectTeacher && !blockedTeachers.has(row.id));
  const defaultTeachers = isSavedSubject
    ? opened.teacherIds
    : opened === undefined && firstFree
      ? [firstFree.id]
      : [];
  // A pick that stops being free (e.g. recurrence changed) drops out, and its row says why.
  const teacherIds = (pickedTeachers ?? defaultTeachers).filter((id) => !blockedTeachers.has(id));

  const teacherOptions: Option[] = teacherRows
    .filter((row) => row.name.toLowerCase().includes(teacherFilter.trim().toLowerCase()))
    .sort(
      (a, b) =>
        Number(blockedTeachers.has(a.id)) - Number(blockedTeachers.has(b.id)) ||
        Number(b.isSubjectTeacher) - Number(a.isSubjectTeacher),
    )
    .map((row) => {
      const { state } = row;
      const option: Option = {
        id: row.id,
        label: row.isSubjectTeacher ? t('cellPicker.subjectTeacher', { name: row.name }) : row.name,
        highlighted: row.isSubjectTeacher,
        disabled: blockedTeachers.has(row.id),
      };
      if (state.kind === 'busy') {
        option.note = t('cellPicker.teacherBusy', place(state.slot));
        option.noteLink = slotLink(state.slot, row.id);
      } else if (state.kind === 'dailyLimit') {
        option.note = t('cellPicker.teacherDailyLimit', {
          day: place(state.slot).day,
          current: formatNumber(state.count, config),
          max: formatNumber(state.max, config),
        });
        option.noteLink = slotLink(state.slot, row.id);
      } else if (state.kind === 'inARow') {
        option.note = t('cellPicker.teacherInARow', {
          run: formatNumber(state.run, config),
          max: formatNumber(state.max, config),
        });
      }
      return option;
    });

  const rooms = (roomsQuery.data?.data ?? []).map((room) => ({
    id: room.id,
    label:
      t('roomsPanel.roomName', { roomNo: room.room_no }) +
      (room.building ? ` · ${room.building}` : ''),
    holder: candidate ? roomHolder(room.id, candidate, booked) : undefined,
  }));
  const roomId = rooms.some((room) => room.id === pickedRoom && room.holder) ? null : pickedRoom;
  const roomOptions: Option[] = rooms
    .filter((room) => room.label.toLowerCase().includes(roomFilter.trim().toLowerCase()))
    .sort((a, b) => Number(Boolean(a.holder)) - Number(Boolean(b.holder)))
    .map(({ id, label, holder }) =>
      holder
        ? {
            id,
            label,
            disabled: true,
            note: t('cellPicker.roomUsed', place(holder)),
            noteLink: slotLink(holder),
          }
        : { id, label },
    );

  const newSubjectTeachers =
    canAssign && subjectId && !isProgram(subjectId) && sectionTeachersQuery.isSuccess
      ? teacherRows.filter((row) => teacherIds.includes(row.id) && !row.isSubjectTeacher)
      : [];

  function toggleTeacher(teacherId: string) {
    patch({
      teacherIds: teacherIds.includes(teacherId)
        ? teacherIds.filter((id) => id !== teacherId)
        : [...teacherIds, teacherId],
    });
  }

  function pickSubject(id: string) {
    if (id === subjectId) return;
    patch({ subjectId: id, teacherIds: null });
  }

  function pickRecurrence(value: string) {
    if (value === recurrence) return;
    patch({
      recurrence: value as SlotRecurrenceValue,
      recurrenceOffset: value === 'MONTHLY' ? 1 : 0,
    });
  }

  /** The tabs with the open one's defaulted teachers and room written down. */
  const settled = drafts.map((row) =>
    row.key === draft.key ? { ...row, teacherIds, roomId } : row,
  );

  function showTab(key: number, rows: Draft[] = settled) {
    setDrafts(rows);
    setActiveKey(key);
    setSubjectFilter('');
    setTeacherFilter('');
    setRoomFilter('');
  }

  function addTab() {
    const key = Math.max(...drafts.map((row) => row.key)) + 1;
    showTab(key, [...settled, { ...toDrafts([undefined])[0]!, key }]);
  }

  function removeTab(key: number) {
    const rows = settled.filter((row) => row.key !== key);
    showTab(key === draft.key ? rows[0]!.key : draft.key, rows);
  }

  const hadMany = (initialValues?.length ?? 0) > 1;

  async function handleSave() {
    const values = settled.map(({ key: _key, teacherIds: picked, ...row }) => ({
      ...row,
      teacherIds: picked ?? [],
    }));
    if (values.some((row) => !row.subjectId || row.teacherIds.length === 0)) return;
    if (onSaveAll && (values.length > 1 || hadMany)) {
      const assigned = sectionTeachersQuery.data ?? [];
      // Matched back by tab key: a tab can be closed while the save is running.
      const keys = settled.map((row) => row.key);
      const done = await onSaveAll(
        values.map((row) => ({
          ...row,
          newSubjectTeacherIds:
            canAssign && !isProgram(row.subjectId) && sectionTeachersQuery.isSuccess
              ? row.teacherIds.filter(
                  (id) =>
                    !assigned.some((a) => a.teacher_id === id && a.subject_id === row.subjectId),
                )
              : [],
        })),
      );
      // Keep new row ids, so saving again after a failure does not add a class twice.
      setDrafts((rows) =>
        rows.map((row) => ({ ...row, slotId: done[keys.indexOf(row.key)]?.slotId ?? row.slotId })),
      );
      return;
    }
    onSave(
      { subjectId, teacherIds, recurrence, recurrenceOffset, roomId },
      newSubjectTeachers.map((row) => row.id),
    );
  }

  // Without the assignment list a new teacher would be saved but never made the subject's teacher.
  const canSave =
    settled.every((row) => row.subjectId !== '' && (row.teacherIds?.length ?? 0) > 0) &&
    (!canAssign || sectionTeachersQuery.isSuccess);

  function tabLabel(row: Draft, index: number) {
    const program = (programsQuery.data ?? []).find(
      (p) => `${PROGRAM_OPTION_PREFIX}${p.id}` === row.subjectId,
    );
    const name = program
      ? program.name
      : row.subjectId
        ? subjectName(
            allSubjectsQuery.data?.find((subject) => subject.id === row.subjectId),
            i18n.language,
          )
        : t('cellPicker.newTab', { n: formatNumber(index + 1, config) });
    const teacher = teachersQuery.data?.find((tch) => tch.id === row.teacherIds?.[0]);
    return teacher
      ? `${name} · ${teacherLabel(teacher.user.full_name, teacher.short_name, 'SHORT')}`
      : name;
  }
  const subjectFilterRef = React.useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          subjectFilterRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('cellPicker.title')}</DialogTitle>
          <DialogDescription>
            <span className="block font-semibold text-text-primary">{sectionLabel}</span>
            {dayLabel && periodLabel && timeLabel
              ? t('cellPicker.cellLabel', { day: dayLabel, period: periodLabel, time: timeLabel })
              : t('cellPicker.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-1 overflow-x-auto border-b border-border-subtle pb-1">
          <div role="tablist" aria-label={t('cellPicker.tabsLabel')} className="flex gap-1">
            {settled.map((row, index) => (
              <span
                key={row.key}
                className={`flex shrink-0 items-center rounded-t-md border border-b-0 ${row.key === draft.key ? 'border-border-functional bg-muted font-medium' : 'border-border-subtle'}`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={row.key === draft.key}
                  className="max-w-48 truncate px-3 py-1.5"
                  onClick={() => showTab(row.key)}
                >
                  {tabLabel(row, index)}
                </button>
                {settled.length > 1 && (
                  <button
                    type="button"
                    aria-label={t('cellPicker.removeTab', { name: tabLabel(row, index) })}
                    className="px-2 py-1.5"
                    onClick={() => removeTab(row.key)}
                  >
                    <XIcon className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </span>
            ))}
          </div>
          {onSaveAll && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t('cellPicker.addTab')}
              onClick={addTab}
            >
              <PlusIcon className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <OptionList
            id="cell-picker-subject"
            label={t('cellPicker.subjectLabel')}
            options={pickOptions}
            selected={[subjectId]}
            onToggle={pickSubject}
            empty={
              subjectsQuery.isSuccess && offered.length === 0
                ? t(
                    subjectsQuery.data.length === 0
                      ? 'cellPicker.noClassSubjects'
                      : 'cellPicker.noEligibleSubjects',
                  )
                : t('cellPicker.noResults')
            }
            filter={{
              value: subjectFilter,
              onChange: setSubjectFilter,
              placeholder: t('cellPicker.subjectFilterPlaceholder'),
              inputRef: subjectFilterRef,
            }}
          />

          {canAssign && sectionTeachersQuery.isError && (
            <ErrorState
              message={t('cellPicker.assignmentsError')}
              retryLabel={t('myRoutine.error.retry')}
              onRetry={() => void sectionTeachersQuery.refetch()}
            />
          )}

          {subjectId && (
            <OptionList
              id="cell-picker-teacher"
              label={t('cellPicker.teacherLabel')}
              help={<HelpHint helpId="academics.routineBuilder.field.teachers" />}
              options={teacherOptions}
              selected={teacherIds}
              onToggle={toggleTeacher}
              empty={t('cellPicker.noResults')}
              filter={{
                value: teacherFilter,
                onChange: setTeacherFilter,
                placeholder: t('cellPicker.teacherFilterPlaceholder'),
              }}
            />
          )}

          <OptionList
            id="cell-picker-room"
            label={t('cellPicker.roomLabel')}
            options={roomOptions}
            selected={roomId ? [roomId] : []}
            onToggle={(id) => patch({ roomId: id === roomId ? null : id })}
            empty={t('cellPicker.noResults')}
            filter={{
              value: roomFilter,
              onChange: setRoomFilter,
              placeholder: t('cellPicker.roomFilterPlaceholder'),
            }}
          />

          <OptionList
            id="cell-picker-recurrence"
            label={t('cellPicker.recurrenceLabel')}
            help={<HelpHint helpId="academics.routineBuilder.field.recurrence" />}
            options={(['WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const).map((value) => ({
              id: value,
              label: t(RECURRENCE_LABEL[value]),
            }))}
            selected={[recurrence]}
            onToggle={pickRecurrence}
            empty=""
          />

          {recurrence !== 'WEEKLY' && (
            <OptionList
              id="cell-picker-offset"
              label={t('cellPicker.recurrenceOffsetLabel')}
              options={(recurrence === 'BIWEEKLY' ? BIWEEKLY_OFFSETS : MONTHLY_OFFSETS).map(
                (offset) => ({
                  id: String(offset),
                  label:
                    recurrence === 'BIWEEKLY'
                      ? t(
                          offset === 0
                            ? 'cellPicker.recurrenceWeekA'
                            : 'cellPicker.recurrenceWeekB',
                        )
                      : offset === -1
                        ? t('cellPicker.recurrenceLast')
                        : t('cellPicker.recurrenceOccurrence', {
                            n: formatNumber(offset, config),
                          }),
                }),
              )}
              selected={[String(recurrenceOffset)]}
              onToggle={(value) => patch({ recurrenceOffset: Number(value) })}
              empty=""
            />
          )}

          {newSubjectTeachers.length > 0 && (
            <p className="rounded-md bg-muted p-3 text-caption">
              {t('cellPicker.willAssign', {
                names: newSubjectTeachers.map((row) => row.name).join(', '),
              })}
            </p>
          )}
        </div>

        <ConflictList violations={violations} />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('cellPicker.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!canSave}
            loading={saving}
            onClick={() => void handleSave()}
          >
            {t('cellPicker.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
