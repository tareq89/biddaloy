/**
 * [103.2] Edit a homework's title, task and grading mode. The change reaches every section (D14);
 * the grading mode locks after the first check (D17), with the reason beside it.
 */
import { HomeworkGradingMode } from '@biddaloy/shared';
import { ApiError } from '@biddaloy/ui/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@biddaloy/ui/components';
import { useUpdateHomework, type Homework } from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';
import * as React from 'react';

export function EditHomeworkDialog({
  homework,
  gradingLocked,
  onClose,
  onSaved,
}: {
  homework: Homework;
  gradingLocked: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('homework');
  const { t: tCommon } = useTranslation('common');
  const update = useUpdateHomework();
  const [title, setTitle] = React.useState(homework.title);
  const [description, setDescription] = React.useState(homework.description ?? '');
  const [gradingMode, setGradingMode] = React.useState(homework.grading_mode);
  const [titleMissing, setTitleMissing] = React.useState(false);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (title.trim() === '') {
      setTitleMissing(true);
      return;
    }
    update.mutate(
      {
        id: homework.id,
        input: {
          title: title.trim(),
          description: description.trim() || null,
          // A locked mode is not sent, so it can never fail the rest of the edit.
          ...(gradingLocked ? {} : { grading_mode: gradingMode }),
        },
      },
      { onSuccess: onSaved },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !update.isPending && onClose()}>
      <DialogContent size="md" closeLabel={tCommon('actions.close')}>
        <DialogHeader>
          <DialogTitle>{t('detail.edit.title')}</DialogTitle>
          <DialogDescription>{t('detail.edit.description')}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="homework-edit-title" className="text-label text-text-primary">
              {t('form.titleLabel')}
            </label>
            <Input
              id="homework-edit-title"
              value={title}
              maxLength={200}
              aria-invalid={titleMissing}
              {...(titleMissing ? { 'aria-describedby': 'homework-edit-title-error' } : {})}
              onChange={(event) => {
                setTitle(event.target.value);
                setTitleMissing(false);
              }}
            />
            {titleMissing && (
              <p
                id="homework-edit-title-error"
                role="alert"
                className="text-caption text-destructive"
              >
                {t('form.errorTitle')}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="homework-edit-description" className="text-label text-text-primary">
              {t('form.descriptionLabel')}
            </label>
            <Textarea
              id="homework-edit-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="homework-edit-mode" className="text-label text-text-primary">
              {t('detail.edit.gradingModeLabel')}
            </label>
            <Select
              value={gradingMode}
              onValueChange={(value) => setGradingMode(value as HomeworkGradingMode)}
              disabled={gradingLocked}
            >
              <SelectTrigger id="homework-edit-mode" aria-describedby="homework-edit-mode-help">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.values(HomeworkGradingMode).map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {t(`form.gradingMode.${mode}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p id="homework-edit-mode-help" className="text-caption text-text-secondary">
              {gradingLocked
                ? t('detail.edit.gradingLocked')
                : t(`form.gradingModeHelp.${gradingMode}`)}
            </p>
          </div>
          {update.isError && (
            <p role="alert" className="text-caption text-destructive">
              {update.error instanceof ApiError && update.error.statusCode === 409
                ? update.error.message
                : t('form.genericError')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={update.isPending}>
              {tCommon('actions.cancel')}
            </Button>
            <Button type="submit" loading={update.isPending}>
              {tCommon('actions.save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
