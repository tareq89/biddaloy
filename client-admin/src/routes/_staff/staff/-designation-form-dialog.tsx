/** Add or edit one designation (job title). Mount it only while it is open. */
import { ApiError } from '@biddaloy/ui/api';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@biddaloy/ui/components';
import { useCreateDesignation, useUpdateDesignation, type Designation } from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';
import * as React from 'react';

import { ErrorText, Field, useCloseGuard } from '../classes/-dialog-kit';

/** Mirrors `server/src/modules/staff-hr/dto/designation.dto.ts`. */
const TITLE_MAX = 200;

export function DesignationFormDialog({
  designation,
  onOpenChange,
  onSaved,
}: {
  /** Omitted = add a new one. */
  designation?: Designation;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('staff');
  const create = useCreateDesignation();
  const update = useUpdateDesignation();
  const mutation = designation ? update : create;

  const [titleEn, setTitleEn] = React.useState(designation?.title_en ?? '');
  const [titleBn, setTitleBn] = React.useState(designation?.title_bn ?? '');
  const [isTeaching, setIsTeaching] = React.useState(designation?.is_teaching ?? false);
  const [showRequired, setShowRequired] = React.useState(false);
  // A fast double-click can submit twice before `isPending` re-renders.
  const inFlight = React.useRef(false);

  const isDirty =
    titleEn !== (designation?.title_en ?? '') ||
    titleBn !== (designation?.title_bn ?? '') ||
    isTeaching !== (designation?.is_teaching ?? false);
  const { requestClose, discardDialog } = useCloseGuard(isDirty, mutation.isPending, onOpenChange);

  const titleMissing = showRequired && !titleEn.trim();
  const isDuplicate = mutation.error instanceof ApiError && mutation.error.statusCode === 409;

  /** An edit makes the last save error stale. */
  const clearError = () => {
    if (mutation.isError) mutation.reset();
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!titleEn.trim()) {
      setShowRequired(true);
      return;
    }
    inFlight.current = true;
    const input = {
      title_en: titleEn.trim(),
      // Sent even when empty, so an edit can clear it (the server stores null).
      title_bn: titleBn.trim(),
      is_teaching: isTeaching,
    };
    const settle = { onSuccess: onSaved, onSettled: () => void (inFlight.current = false) };
    if (designation) update.mutate({ id: designation.id, input }, settle);
    else create.mutate(input, settle);
  }

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && requestClose()}>
        <DialogContent size="sm" onInteractOutside={(e) => e.preventDefault()}>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>
                {designation ? t('designations.edit') : t('designations.add')}
              </DialogTitle>
              <DialogDescription>{t('designations.formText')}</DialogDescription>
            </DialogHeader>

            <Field id="designation-en" label={t('designations.titleEn')} required>
              <Input
                id="designation-en"
                value={titleEn}
                maxLength={TITLE_MAX}
                aria-invalid={titleMissing}
                aria-describedby={titleMissing ? 'designation-en-error' : undefined}
                onChange={(e) => {
                  setTitleEn(e.target.value);
                  clearError();
                }}
              />
              {titleMissing && (
                <div id="designation-en-error">
                  <ErrorText>{t('designations.titleRequired')}</ErrorText>
                </div>
              )}
            </Field>

            <Field id="designation-bn" label={t('designations.titleBn')}>
              <Input
                id="designation-bn"
                value={titleBn}
                maxLength={TITLE_MAX}
                onChange={(e) => {
                  setTitleBn(e.target.value);
                  clearError();
                }}
              />
            </Field>

            <label className="flex min-h-11 items-center gap-3 md:min-h-8">
              <Checkbox
                checked={isTeaching}
                onCheckedChange={(checked) => {
                  setIsTeaching(checked === true);
                  clearError();
                }}
              />
              {t('designations.isTeaching')}
            </label>

            {mutation.isError && (
              <ErrorText>
                {isDuplicate ? t('designations.duplicate') : t('designations.saveError')}
              </ErrorText>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={requestClose}
              >
                {t('actions.cancel', { ns: 'common' })}
              </Button>
              <Button type="submit" loading={mutation.isPending}>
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
