/** Rename one grading scale. Its year and class are fixed when it is created. */
import {
  Button,
  closedYearErrorText,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@biddaloy/ui/components';
import { useUpdateGradingScale, type GradingScale } from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';
import * as React from 'react';

import { ErrorText, Field, useCloseGuard } from '../classes/-dialog-kit';

export function RenameScaleDialog({
  scale,
  onOpenChange,
}: {
  scale: GradingScale;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('grading');
  const rename = useUpdateGradingScale(scale.id);
  const [name, setName] = React.useState(scale.name);
  const trimmed = name.trim();
  const { requestClose, discardDialog } = useCloseGuard(
    name !== scale.name,
    rename.isPending,
    onOpenChange,
  );

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && requestClose()}>
        <DialogContent size="sm" onInteractOutside={(e) => e.preventDefault()}>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!trimmed || trimmed === scale.name || rename.isPending) return;
              rename.mutate({ name: trimmed }, { onSuccess: () => onOpenChange(false) });
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('renameDialog.title')}</DialogTitle>
            </DialogHeader>
            <Field id="scale-rename" label={t('createDialog.nameLabel')} required>
              <Input
                id="scale-rename"
                value={name}
                maxLength={200}
                onChange={(event) => {
                  setName(event.target.value);
                  if (rename.isError) rename.reset();
                }}
              />
            </Field>
            {rename.isError && (
              <ErrorText>
                {closedYearErrorText(rename.error, t('renameDialog.errorMessage'))}
              </ErrorText>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={rename.isPending}
                onClick={requestClose}
              >
                {t('actions.cancel', { ns: 'common' })}
              </Button>
              <Button
                type="submit"
                loading={rename.isPending}
                disabled={!trimmed || trimmed === scale.name}
              >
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
