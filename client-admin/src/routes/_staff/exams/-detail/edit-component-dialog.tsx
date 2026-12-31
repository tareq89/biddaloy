/**
 * Edit one exam part: its name, full marks and pass marks. The kind is fixed,
 * and an attendance part has no marks of its own, so only its name changes.
 */
import { ExamComponentSource } from '@biddaloy/shared';
import { ApiError } from '@biddaloy/ui/api';
import {
  Button,
  closedYearErrorText,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  HelpHint,
  Input,
} from '@biddaloy/ui/components';
import { useUpdateExamComponent, type ExamComponent } from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';
import * as React from 'react';

import { ErrorText, Field, useCloseGuard } from '../../classes/-dialog-kit';

/** Drops the stored `.00`, so 70.00 reads 70. */
const plain = (value: string | number | null) => (value === null ? '' : String(Number(value)));

export function EditComponentDialog({
  examId,
  component,
  onOpenChange,
}: {
  examId: string;
  component: ExamComponent;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('exams');
  const update = useUpdateExamComponent(examId);
  const derived = component.source === ExamComponentSource.DERIVED;
  const initial = {
    name: component.name,
    full: plain(component.full_marks),
    pass: plain(component.pass_marks),
  };
  const [name, setName] = React.useState(initial.name);
  const [full, setFull] = React.useState(initial.full);
  const [pass, setPass] = React.useState(initial.pass);
  const [problem, setProblem] = React.useState<string | null>(null);
  // A fast double-click can submit twice before `isPending` re-renders.
  const inFlight = React.useRef(false);

  const isDirty = name !== initial.name || full !== initial.full || pass !== initial.pass;
  const { requestClose, discardDialog } = useCloseGuard(isDirty, update.isPending, onOpenChange);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const passText = pass.trim();
    if (!name.trim()) return setProblem('componentsPanel.errorNameRequired');
    if (!derived) {
      if (!(Number(full) > 0)) return setProblem('componentsPanel.errorFullMarksInvalid');
      if (passText !== '' && !(Number(passText) >= 0 && Number(passText) <= Number(full))) {
        return setProblem('componentsPanel.errorPassMarksInvalid');
      }
    }
    setProblem(null);
    inFlight.current = true;
    update.mutate(
      {
        id: component.id,
        input: {
          name: name.trim(),
          // Only what changed: a new full mark is checked against every mark already entered.
          ...(!derived && full !== initial.full ? { full_marks: full.trim() } : {}),
          ...(!derived && pass !== initial.pass ? { pass_marks: passText || null } : {}),
        },
      },
      {
        onSuccess: () => onOpenChange(false),
        onSettled: () => void (inFlight.current = false),
      },
    );
  }

  let serverError: string | null = null;
  if (update.isError) {
    const { error } = update;
    if (error instanceof ApiError && error.details?.code === 'FULL_MARKS_BELOW_ENTERED') {
      serverError = t('componentsPanel.errorBelowEntered');
    } else {
      serverError = closedYearErrorText(error, t('componentsPanel.editError'));
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && requestClose()}>
        <DialogContent size="sm" onInteractOutside={(e) => e.preventDefault()}>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <div className="flex items-center gap-1">
                <DialogTitle>{t('componentsPanel.editTitle')}</DialogTitle>
                <HelpHint helpId="examsResults.exams.action.editComponent" />
              </div>
              <DialogDescription>
                {derived
                  ? t('componentsPanel.attendanceHint')
                  : t('componentsPanel.editDescription')}
              </DialogDescription>
            </DialogHeader>
            <Field id="edit-component-name" label={t('componentsPanel.nameLabel')} required>
              <Input
                id="edit-component-name"
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            {!derived && (
              <div className="grid grid-cols-2 gap-4">
                <Field
                  id="edit-component-full"
                  label={t('componentsPanel.columnFullMarks')}
                  required
                >
                  <Input
                    id="edit-component-full"
                    inputMode="decimal"
                    value={full}
                    onChange={(e) => setFull(e.target.value)}
                  />
                </Field>
                <Field id="edit-component-pass" label={t('componentsPanel.columnPassMarks')}>
                  <Input
                    id="edit-component-pass"
                    inputMode="decimal"
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                  />
                </Field>
              </div>
            )}
            {problem ? (
              <ErrorText>{t(problem)}</ErrorText>
            ) : serverError ? (
              <ErrorText>{serverError}</ErrorText>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={update.isPending}
                onClick={requestClose}
              >
                {t('actions.cancel', { ns: 'common' })}
              </Button>
              <Button type="submit" loading={update.isPending}>
                {t('actions.save', { ns: 'common' })}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {discardDialog}
    </>
  );
}
