/**
 * [103.1] One portal homework item's send-a-photo block: what was sent, and the button to send
 * or replace it. Gone once a teacher has checked it or the due date has passed (D1, D17).
 */
import { ApiError, captureNotificationTenant, notifyOutcome } from '@biddaloy/ui/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  StatusBadge,
} from '@biddaloy/ui/components';
import { useRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { formatNumber } from '@biddaloy/ui/utils';
import { CameraIcon } from 'lucide-react';
import * as React from 'react';

import { FileUploadWidget } from '../../components/homework/file-upload-widget';

import { useSendHomework, type FamilyHomeworkList } from './-use-family-homework';

/** Statuses whose server message is a fixed sentence written for the person (Rule 23). */
const SERVER_SENTENCE = [400, 409, 422, 503];

export function HomeworkSubmit({
  item,
  studentId,
  today,
}: {
  item: FamilyHomeworkList['items'][number];
  studentId: string;
  /** The school's today, `YYYY-MM-DD`. */
  today: string;
}) {
  const { t } = useTranslation('portal');
  const { t: tCommon } = useTranslation('common');
  const config = useRegionConfig();
  const send = useSendHomework(studentId);
  const [open, setOpen] = React.useState(false);
  const [files, setFiles] = React.useState<File[]>([]);
  const [busy, setBusy] = React.useState(false);
  // A 409 removes the button (refetch), so its sentence lives on the card, not in the dialog.
  const [locked, setLocked] = React.useState<string>();

  const sent = item.file_names.length > 0;
  const pastDue = item.due_date < today;
  const list = item.file_names
    .map((name, i) =>
      t(/\.pdf$/i.test(name) ? 'homework.pdfNumber' : 'homework.photoNumber', {
        n: formatNumber(i + 1, config),
      }),
    )
    .join(', ');
  const error =
    send.error instanceof ApiError && SERVER_SENTENCE.includes(send.error.statusCode)
      ? send.error.message
      : t('homework.sendFailed');

  function openDialog() {
    send.reset();
    setLocked(undefined);
    setFiles([]);
    setBusy(false);
    setOpen(true);
  }

  function handleSend() {
    send.mutate(
      { assignmentId: item.assignment_id, files },
      {
        onSuccess: () => {
          setOpen(false);
          notifyOutcome({
            tenantId: captureNotificationTenant(),
            variant: 'success',
            message: t('homework.sentToast'),
          });
        },
        onError: (err) => {
          if (err instanceof ApiError && err.statusCode === 409) {
            setOpen(false);
            setLocked(err.message);
          }
        },
      },
    );
  }

  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      {sent && <p>{t('homework.sent', { list })}</p>}
      {item.checked ? (
        <>
          <StatusBadge tone="success" label={t('homework.checked')} />
          <p className="text-caption text-text-secondary">{t('homework.checkedNote')}</p>
        </>
      ) : (
        <>
          {!sent && <StatusBadge tone="neutral" label={t('homework.notSent')} />}
          {pastDue ? (
            <p className="text-caption text-text-secondary">{t('homework.pastDue')}</p>
          ) : (
            <Button
              type="button"
              variant={sent ? 'outline' : 'default'}
              className="min-h-11 w-full md:w-auto"
              onClick={openDialog}
            >
              <CameraIcon aria-hidden="true" />
              {sent ? t('homework.changePhoto') : t('homework.sendPhoto')}
              <span className="sr-only">: {item.title}</span>
            </Button>
          )}
        </>
      )}
      {locked && (
        <p role="alert" className="text-caption text-destructive">
          {locked}
        </p>
      )}

      <Dialog open={open} onOpenChange={(next) => !send.isPending && setOpen(next)}>
        <DialogContent size="sm" closeLabel={tCommon('actions.close')}>
          <DialogHeader>
            <DialogTitle>{t('homework.sendPhoto')}</DialogTitle>
            <DialogDescription>
              {sent ? t('homework.replaceHint', { title: item.title }) : item.title}
            </DialogDescription>
          </DialogHeader>
          <FileUploadWidget
            onFilesSelected={(next) => {
              send.reset();
              setFiles(next);
            }}
            onBusyChange={setBusy}
            disabled={send.isPending}
          />
          {send.isError && (
            <p role="alert" className="text-caption text-destructive">
              {error}
            </p>
          )}
          <Button
            type="button"
            disabled={files.length === 0 || busy}
            loading={send.isPending}
            onClick={handleSend}
          >
            {t('homework.send')}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
