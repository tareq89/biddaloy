/**
 * [103.8] Upload a topic list (.csv / .xlsx: class, subject, name, description) in a dialog:
 * check first, then save. Same flow as `academics/homework/import.tsx`; the server checks
 * access and duplicates per row.
 */
import { captureNotificationTenant, notifyOutcome } from '@biddaloy/ui/api';
import {
  BulkUploadPreview,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@biddaloy/ui/components';
import {
  useCommitSyllabusUpload,
  useValidateSyllabusUpload,
  type PreviewResult,
  type SyllabusUploadResult,
  type SyllabusUploadSummary,
} from '@biddaloy/ui/hooks';
import {
  RegionConfigProvider,
  useRegionConfig,
  useTenantRegionConfig,
  useTranslation,
} from '@biddaloy/ui/i18n';
import { downloadCsv, formatNumber, importFileErrorKey } from '@biddaloy/ui/utils';
import { Download } from 'lucide-react';
import * as React from 'react';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // mirrors the server's multer limit
/** Verbatim from `server/src/modules/homework/syllabus-bulk-upload.parser.ts`. */
const HEADERS = ['class', 'subject', 'name', 'description'];

export interface TopicImportDialogProps {
  onClose: () => void;
  /** Fills the sample file, so it is valid for what is on screen. */
  className?: string | undefined;
  subjectName?: string | undefined;
}

export function TopicImportDialog(props: TopicImportDialogProps) {
  const regionConfig = useTenantRegionConfig();
  return (
    <RegionConfigProvider value={regionConfig}>
      <TopicImportContent {...props} />
    </RegionConfigProvider>
  );
}

function TopicImportContent({ onClose, className, subjectName }: TopicImportDialogProps) {
  const { t } = useTranslation('syllabus');
  const { t: tCommon } = useTranslation('common');
  const regionConfig = useRegionConfig();
  const { mutateAsync: validateAsync } = useValidateSyllabusUpload();
  const commitMutation = useCommitSyllabusUpload();
  const { mutateAsync: commitAsync } = commitMutation;

  const validate = React.useCallback(
    (file: File, onProgress: (percent: number) => void) =>
      validateAsync({ file, onProgress }).catch((err: unknown) => {
        const fileKey = importFileErrorKey(err);
        throw fileKey ? new Error(tCommon(`importFileErrors.${fileKey}`), { cause: err }) : err;
      }),
    [validateAsync, tCommon],
  );
  const commit = React.useCallback(
    (stagingId: string) => {
      // Captured now: the user may have switched school by the time it fails.
      const tenantId = captureNotificationTenant();
      return commitAsync(stagingId).catch((err: unknown) => {
        notifyOutcome({ tenantId, variant: 'error', message: t('import.failed') });
        throw err;
      });
    },
    [commitAsync, t],
  );

  function downloadSample() {
    downloadCsv('syllabus-topics.csv', [
      HEADERS,
      ...['Chapter 1', 'Chapter 2', 'Chapter 3'].map((name) => [
        className ?? 'Class 6',
        subjectName ?? 'Mathematics',
        name,
        '',
      ]),
    ]);
  }

  function renderSummary(result: PreviewResult<SyllabusUploadSummary>) {
    const { preview, rows_to_create: count } = result.summary;
    return (
      <div className="flex flex-col gap-2">
        <p className="font-medium">
          {t('import.willAdd', { count, n: formatNumber(count, regionConfig) })}
        </p>
        <ul className="divide-y divide-border-subtle">
          {preview.map((row) => (
            <li key={row.row} className="py-2">
              <p>{row.name}</p>
              <p className="text-caption text-text-secondary">
                {row.class} · {row.subject}
              </p>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !commitMutation.isPending && onClose()}>
      <DialogContent size="lg" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('import.title')}</DialogTitle>
          <DialogDescription>{t('import.explanation')}</DialogDescription>
        </DialogHeader>
        <Button
          type="button"
          variant="outline"
          className="h-11 w-full md:h-9 md:w-fit"
          onClick={downloadSample}
        >
          <Download aria-hidden="true" />
          {t('import.sample')}
        </Button>
        <BulkUploadPreview<SyllabusUploadSummary, SyllabusUploadResult>
          accept=".csv,.xlsx"
          maxFileSize={MAX_FILE_SIZE}
          validate={validate}
          commit={commit}
          renderSummary={renderSummary}
          renderDone={(result) => (
            <div className="flex flex-col gap-3">
              <p role="status">
                {t('import.added', {
                  count: result.success_count,
                  n: formatNumber(result.success_count, regionConfig),
                })}
              </p>
              <Button type="button" className="md:w-fit" onClick={onClose}>
                {tCommon('actions.close')}
              </Button>
            </div>
          )}
        />
      </DialogContent>
    </Dialog>
  );
}
