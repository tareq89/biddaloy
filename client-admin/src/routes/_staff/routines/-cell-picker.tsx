/**
 * [21.8.1] Opened on `Enter`/type-ahead over a grid cell. Every choice is a
 * click-to-toggle list (`-option-list.tsx`). Teachers show after a subject is
 * picked: this section's subject teachers first, the first free one
 * pre-selected on a new period. Busy teachers and occupied rooms are disabled
 * with the reason (`-availability.ts`).
 */
import { Permission } from '@biddaloy/shared';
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
  startsAt: string;
  endsAt: string;
  sequence: number;
  validFrom: string;
  validTo: string | null;
}

export interface CellPickerValue {
  subjectId: string;
  teacherIds: string[];
  recurrence: SlotRecurrenceValue;
  recurrenceOffset: number;
  /** Optional room; `null` means none. */
  roomId: string | null;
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
  const allSubjectsQuery = useAllSubjects();
  const teachersQuery = useAllTeachers();
  const sectionTeachersQuery = useSectionTeachers(classId, sectionId);
  const roomsQuery = useRooms();
  const slotsQuery = useRoutineSlots(timing?.routineId);
  const periodLookup = usePeriodSlotLookup();
  const sectionLookup = useSectionLookup();
  const settingsQuery = useSchoolSettings(getActiveTenant() ?? '');

  const [subjectFilter, setSubjectFilter] = React.useState(initialFilter ?? '');
  const [subjectId, setSubjectId] = React.useState(initialValue?.subjectId ?? '');
  const [teacherFilter, setTeacherFilter] = React.useState('');
  const [roomFilter, setRoomFilter] = React.useState('');
  // `null` = untouched, so the default can follow data that loads late.
  const [pickedTeachers, setPickedTeachers] = React.useState<string[] | null>(
    initialValue?.teacherIds ?? null,
  );
  const [recurrence, setRecurrence] = React.useState<SlotRecurrenceValue>(
    initialValue?.recurrence ?? 'WEEKLY',
  );
  const [recurrenceOffset, setRecurrenceOffset] = React.useState(
    initialValue?.recurrenceOffset ?? 0,
  );
  const [pickedRoom, setPickedRoom] = React.useState<string | null>(initialValue?.roomId ?? null);

  React.useEffect(() => {
    if (!open) return;
    setSubjectFilter(initialFilter ?? '');
    setSubjectId(initialValue?.subjectId ?? '');
    setTeacherFilter('');
    setRoomFilter('');
    setPickedTeachers(initialValue?.teacherIds ?? null);
    setRecurrence(initialValue?.recurrence ?? 'WEEKLY');
    setRecurrenceOffset(initialValue?.recurrenceOffset ?? 0);
    setPickedRoom(initialValue?.roomId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reseed only on open, not every keystroke
  }, [open]);

  const candidate: Candidate | undefined = timing && {
    id: timing.slotId,
    weekday: timing.weekday,
    starts_at: timing.startsAt,
    ends_at: timing.endsAt,
    period_sequence: timing.sequence,
    recurrence,
    recurrence_offset: recurrenceOffset,
    valid_from: timing.validFrom,
    valid_to: timing.validTo,
  };
  const booked: BookedSlot[] = (slotsQuery.data ?? []).flatMap(({ slot, teacher_ids }) => {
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
  const isSavedSubject = initialValue !== undefined && subjectId === initialValue.subjectId;
  const firstFree = teacherRows.find((row) => row.isSubjectTeacher && !blockedTeachers.has(row.id));
  const defaultTeachers = isSavedSubject
    ? initialValue.teacherIds
    : initialValue === undefined && firstFree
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
    canAssign && subjectId && sectionTeachersQuery.isSuccess
      ? teacherRows.filter((row) => teacherIds.includes(row.id) && !row.isSubjectTeacher)
      : [];

  function toggleTeacher(teacherId: string) {
    setPickedTeachers(
      teacherIds.includes(teacherId)
        ? teacherIds.filter((id) => id !== teacherId)
        : [...teacherIds, teacherId],
    );
  }

  function pickSubject(id: string) {
    if (id === subjectId) return;
    setSubjectId(id);
    setPickedTeachers(null);
  }

  function pickRecurrence(value: string) {
    if (value === recurrence) return;
    setRecurrence(value as SlotRecurrenceValue);
    setRecurrenceOffset(value === 'MONTHLY' ? 1 : 0);
  }

  function handleSave() {
    if (!subjectId || teacherIds.length === 0) return;
    onSave(
      { subjectId, teacherIds, recurrence, recurrenceOffset, roomId },
      newSubjectTeachers.map((row) => row.id),
    );
  }

  // Without the assignment list a new teacher would be saved but never made the subject's teacher.
  const canSave =
    subjectId !== '' && teacherIds.length > 0 && (!canAssign || sectionTeachersQuery.isSuccess);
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

        <div className="flex flex-col gap-4">
          <OptionList
            id="cell-picker-subject"
            label={t('cellPicker.subjectLabel')}
            options={subjectOptions}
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
            onToggle={(id) => setPickedRoom(id === roomId ? null : id)}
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
              onToggle={(value) => setRecurrenceOffset(Number(value))}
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
          <Button type="button" disabled={!canSave} loading={saving} onClick={handleSave}>
            {t('cellPicker.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
