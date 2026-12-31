/** Add or edit one subject of the school. Mount it only while it is open. */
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
import { useCreateSubject, useUpdateSubject, type Subject } from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';
import * as React from 'react';

import { ErrorText, Field, useCloseGuard } from '../classes/-dialog-kit';

/** Mirrors `server/src/modules/academics/dto/subjects.dto.ts`. */
const NAME_MAX = 100;
const CODE_MAX = 20;

export interface SubjectFormDialogProps {
  /** Omitted = add a new subject. */
  subject?: Subject;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function SubjectFormDialog({ subject, onOpenChange, onSaved }: SubjectFormDialogProps) {
  const { t } = useTranslation('subjects');
  const createSubject = useCreateSubject();
  const updateSubject = useUpdateSubject(subject?.id ?? '');
  const mutation = subject ? updateSubject : createSubject;

  const initial = {
    name_en: subject?.name_en ?? '',
    name_bn: subject?.name_bn ?? '',
    code: subject?.code ?? '',
    is_active: subject?.is_active ?? true,
  };
  const [values, setValues] = React.useState(initial);
  const [showRequired, setShowRequired] = React.useState(false);
  // A fast double-click can submit twice before `isPending` re-renders.
  const inFlight = React.useRef(false);

  const isDirty = (Object.keys(initial) as (keyof typeof initial)[]).some(
    (key) => values[key] !== initial[key],
  );
  const { requestClose, discardDialog } = useCloseGuard(isDirty, mutation.isPending, onOpenChange);

  const nameMissing = showRequired && !values.name_en.trim();
  const codeMissing = showRequired && !values.code.trim();
  const isDuplicate = mutation.error instanceof ApiError && mutation.error.statusCode === 409;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const body = {
      name_en: values.name_en.trim(),
      // Sent even when empty, so an edit can clear it (the server stores null).
      name_bn: values.name_bn.trim(),
      code: values.code.trim(),
      is_active: values.is_active,
    };
    if (!body.name_en || !body.code) {
      setShowRequired(true);
      return;
    }
    inFlight.current = true;
    const settle = { onSuccess: onSaved, onSettled: () => void (inFlight.current = false) };
    if (subject) updateSubject.mutate(body, settle);
    else createSubject.mutate(body, settle);
  }

  const text = (key: 'name_en' | 'name_bn' | 'code', max: number, missing = false) => ({
    id: `subject-${key}`,
    value: values[key],
    maxLength: max,
    'aria-required': key !== 'name_bn',
    'aria-invalid': missing,
    'aria-describedby': missing ? `subject-${key}-error` : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      setValues((prev) => ({ ...prev, [key]: event.target.value })),
  });

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && requestClose()}>
        <DialogContent size="sm" onInteractOutside={(e) => e.preventDefault()}>
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{subject ? t('edit') : t('add')}</DialogTitle>
              <DialogDescription>{t('formDescription')}</DialogDescription>
            </DialogHeader>

            <Field id="subject-name_en" label={t('fields.nameEn')} required>
              <Input {...text('name_en', NAME_MAX, nameMissing)} />
              {nameMissing && (
                <div id="subject-name_en-error">
                  <ErrorText>{t('nameRequired')}</ErrorText>
                </div>
              )}
            </Field>

            <Field id="subject-name_bn" label={t('fields.nameBn')}>
              <Input {...text('name_bn', NAME_MAX)} />
            </Field>

            <Field
              id="subject-code"
              label={t('fields.code')}
              required
              helpId="academics.subjects.field.code"
            >
              <Input
                {...text('code', CODE_MAX, codeMissing)}
                {...(isDuplicate && !codeMissing
                  ? { 'aria-invalid': true, 'aria-describedby': 'subject-code-duplicate' }
                  : {})}
              />
              {codeMissing && (
                <div id="subject-code-error">
                  <ErrorText>{t('codeRequired')}</ErrorText>
                </div>
              )}
            </Field>

            <label className="flex min-h-11 items-center gap-3 md:min-h-8">
              <Checkbox
                checked={values.is_active}
                onCheckedChange={(checked) =>
                  setValues((prev) => ({ ...prev, is_active: checked === true }))
                }
              />
              {t('activeLabel')}
            </label>

            {mutation.isError && (
              <div id={isDuplicate ? 'subject-code-duplicate' : undefined}>
                <ErrorText>{isDuplicate ? t('duplicateCode') : t('saveError')}</ErrorText>
              </div>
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
                {mutation.isPending ? t('saving') : t('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {discardDialog}
    </>
  );
}
