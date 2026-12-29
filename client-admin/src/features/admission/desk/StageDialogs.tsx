/** Add, edit or remove one test step of a round. Mount a dialog only while it is open. */
import { ApiError } from '@biddaloy/ui/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  HelpHint,
  Input,
  isYearClosedError,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@biddaloy/ui/components';
import {
  useCreateAdmissionStage,
  useRemoveAdmissionStage,
  useUpdateAdmissionStage,
  type AdmissionStageRow,
} from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';
import * as React from 'react';

import {
  DangerConfirmDialog,
  ErrorText,
  Field,
  useCloseGuard,
} from '../../../routes/_staff/classes/-dialog-kit';

/** `NONE` and `FIRST_COME` are kinds of a whole round, not a step somebody adds. */
export const EDITABLE_KINDS = ['WRITTEN', 'VIVA', 'GPA', 'LOTTERY'] as const;
type EditableKind = (typeof EDITABLE_KINDS)[number];
export const isEditableKind = (kind: string): kind is EditableKind =>
  (EDITABLE_KINDS as readonly string[]).includes(kind);

/** Mirrors the server: `stage.dto.ts` and `admission-stage.service.ts`. */
const TITLE_MAX = 200;
const MARKS_MAX = 1000;

const ERROR_KEYS: Record<string, string> = {
  ADMISSION_STAGE_HAS_RESULTS: 'manage.errors.hasResults',
  ADMISSION_STAGE_MARKS_LOCKED: 'manage.errors.marksLocked',
  ADMISSION_STAGES_LOCKED: 'manage.errors.locked',
};

function useStageErrorText() {
  const { t } = useTranslation('admission-stages');
  return (error: unknown, fallback: string): string => {
    if (isYearClosedError(error)) return error.message;
    const code = error instanceof ApiError ? error.details?.code : undefined;
    return t((typeof code === 'string' && ERROR_KEYS[code]) || fallback);
  };
}

export function StageFormDialog({
  roundId,
  stage,
  onOpenChange,
  onSaved,
}: {
  roundId: string;
  /** Omitted = add a new step at the end. */
  stage?: AdmissionStageRow;
  onOpenChange: (open: boolean) => void;
  onSaved: (stageId: string) => void;
}) {
  const { t } = useTranslation('admission-stages');
  const { t: tDesk } = useTranslation('admission-desk');
  const { t: tCommon } = useTranslation('common');
  const errorText = useStageErrorText();
  const create = useCreateAdmissionStage(roundId);
  const update = useUpdateAdmissionStage(roundId);
  const mutation = stage ? update : create;

  const initialMarks = stage ? String(stage.max_score ?? '') : '100';
  const [kind, setKind] = React.useState<string>(stage?.kind ?? 'WRITTEN');
  const [title, setTitle] = React.useState(stage?.title ?? '');
  const [marks, setMarks] = React.useState(initialMarks);
  const [marksInvalid, setMarksInvalid] = React.useState(false);
  // A fast double-click can submit twice before `isPending` re-renders.
  const inFlight = React.useRef(false);

  const hasMarks = kind !== 'LOTTERY';
  const isDirty =
    title !== (stage?.title ?? '') || marks !== initialMarks || kind !== (stage?.kind ?? 'WRITTEN');
  const { requestClose, discardDialog } = useCloseGuard(isDirty, mutation.isPending, onOpenChange);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const total = Number(marks);
    // An old step with no full marks (pass or fail only) may stay that way.
    const keepsNoMarks = stage?.max_score === null && marks.trim() === '';
    if (hasMarks && !keepsNoMarks && !(total > 0 && total <= MARKS_MAX)) {
      setMarksInvalid(true);
      return;
    }
    inFlight.current = true;
    const settle = {
      onSuccess: (saved: AdmissionStageRow) => onSaved(saved.id),
      onSettled: () => void (inFlight.current = false),
    };
    const total_marks = hasMarks && !keepsNoMarks ? { total_marks: total } : {};
    if (stage) {
      update.mutate(
        {
          stageId: stage.id,
          title: title.trim() || null,
          // The server replaces the whole config, so the date, time and venue go back with it.
          config: { ...stage.config, ...total_marks },
        },
        settle,
      );
    } else {
      create.mutate(
        {
          kind: kind as EditableKind,
          title: title.trim() || null,
          config: { list_order: hasMarks ? 'MERIT' : 'MANUAL', ...total_marks },
        },
        settle,
      );
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && requestClose()}>
        <DialogContent size="sm" onInteractOutside={(e) => e.preventDefault()}>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <div className="flex items-center gap-1">
                <DialogTitle>{stage ? t('manage.edit') : t('manage.add')}</DialogTitle>
                {stage && <HelpHint helpId="people.admissionStages.action.editStep" />}
              </div>
              <DialogDescription>
                {stage ? t('manage.editText') : t('manage.addText')}
              </DialogDescription>
            </DialogHeader>

            {!stage && (
              <Field id="stage-kind" label={t('manage.kind')} required>
                <Select value={kind} onValueChange={setKind}>
                  <SelectTrigger id="stage-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EDITABLE_KINDS.map((value) => (
                      <SelectItem key={value} value={value}>
                        {tDesk(`desk.steps.kind.${value}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}

            <Field id="stage-title" label={t('manage.title')}>
              <Input
                id="stage-title"
                value={title}
                maxLength={TITLE_MAX}
                placeholder={isEditableKind(kind) ? tDesk(`desk.steps.kind.${kind}`) : undefined}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>

            {hasMarks && (
              <Field id="stage-marks" label={t('manage.fullMarks')} required>
                <Input
                  id="stage-marks"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={MARKS_MAX}
                  step="any"
                  value={marks}
                  aria-invalid={marksInvalid}
                  aria-describedby={marksInvalid ? 'stage-marks-error' : undefined}
                  onChange={(e) => {
                    setMarks(e.target.value);
                    setMarksInvalid(false);
                  }}
                />
                {marksInvalid && (
                  <div id="stage-marks-error">
                    <ErrorText>{t('manage.errors.fullMarks')}</ErrorText>
                  </div>
                )}
              </Field>
            )}

            {mutation.isError && (
              <ErrorText>{errorText(mutation.error, 'manage.errors.save')}</ErrorText>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={requestClose}
              >
                {tCommon('actions.cancel')}
              </Button>
              <Button type="submit" loading={mutation.isPending}>
                {tCommon('actions.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {discardDialog}
    </>
  );
}

export function RemoveStageDialog({
  roundId,
  stage,
  name,
  onOpenChange,
  onRemoved,
}: {
  roundId: string;
  stage: AdmissionStageRow;
  name: string;
  onOpenChange: (open: boolean) => void;
  onRemoved: () => void;
}) {
  const { t } = useTranslation('admission-stages');
  const errorText = useStageErrorText();
  const remove = useRemoveAdmissionStage(roundId);
  return (
    <DangerConfirmDialog
      open
      onOpenChange={onOpenChange}
      title={t('manage.removeTitle')}
      description={t('manage.removeText', { name })}
      error={remove.isError ? errorText(remove.error, 'manage.errors.remove') : undefined}
      confirmLabel={t('manage.remove')}
      busy={remove.isPending}
      onConfirm={() => remove.mutate(stage.id, { onSuccess: onRemoved })}
      helpId="people.admissionStages.action.removeStep"
    />
  );
}
