/**
 * `/subjects/import`: add many subjects from one CSV/XLSX. Same
 * check-then-save flow as `/academics/homework/import`; the server saves all
 * rows or none.
 */
import { captureNotificationTenant, notifyOutcome } from '@biddaloy/ui/api';
import {
  BulkUploadPreview,
  Button,
  Card,
  ConfirmDialog,
  RoutePending,
  type BulkUploadPreviewController,
} from '@biddaloy/ui/components';
import {
  useCommitSubjectUpload,
  useValidateSubjectUpload,
  type SubjectUploadResult,
  type SubjectUploadSummary,
} from '@biddaloy/ui/hooks';
import { useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { FullPageShell, useCloseFullPage } from '@biddaloy/ui/shells';
import { downloadCsv, formatNumber, importFileErrorKey } from '@biddaloy/ui/utils';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { DownloadIcon, RotateCcwIcon } from 'lucide-react';
import * as React from 'react';

import { loadRouteNamespaces } from '../../../route-loaders';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // mirrors the server's multer limit

/** Header row verbatim from `server/src/modules/academics/subject-import.service.ts`. */
const TEMPLATE = [
  ['name_en', 'name_bn', 'code'],
  ['Mathematics', 'গণিত', 'MATH'],
];

export const Route = createFileRoute('/_staff/subjects/import')({
  loader: () => loadRouteNamespaces('subjects', 'bulkImport', 'common'),
  pendingComponent: ImportSubjectsPending,
  component: ImportSubjectsPage,
});

function ImportSubjectsPage() {
  const { t } = useTranslation('subjects');
  const { t: tCommon } = useTranslation('common');
  const regionConfig = useTenantRegionConfig();
  const navigate = useNavigate();
  const { mutateAsync: validateAsync } = useValidateSubjectUpload();
  const { mutateAsync: commitAsync } = useCommitSubjectUpload();

  // The tenant is read before the request starts: the user may switch schools
  // while it runs.
  const notifyFailed = React.useCallback(
    (tenantId: ReturnType<typeof captureNotificationTenant>) =>
      notifyOutcome({
        tenantId,
        variant: 'error',
        message: t('import.failed'),
      }),
    [t],
  );
  const validate = React.useCallback(
    (file: File, onProgress: (percent: number) => void) => {
      const tenantId = captureNotificationTenant();
      return validateAsync({ file, onProgress }).catch((err: unknown) => {
        notifyFailed(tenantId);
        const fileKey = importFileErrorKey(err);
        throw fileKey ? new Error(tCommon(`importFileErrors.${fileKey}`), { cause: err }) : err;
      });
    },
    [validateAsync, notifyFailed, tCommon],
  );
  const commit = React.useCallback(
    (stagingId: string) => {
      const tenantId = captureNotificationTenant();
      return commitAsync(stagingId).catch((err: unknown) => {
        notifyFailed(tenantId);
        throw err;
      });
    },
    [commitAsync, notifyFailed],
  );

  const backToList = () => void navigate({ to: '/subjects' });
  const close = useCloseFullPage(backToList);
  const [controller, setController] = React.useState<
    BulkUploadPreviewController<SubjectUploadSummary, SubjectUploadResult> | undefined
  >(undefined);
  const [discardOpen, setDiscardOpen] = React.useState(false);

  const status = controller?.status ?? 'idle';
  const committing = status === 'committing';
  const previewing = status === 'preview' || committing;
  const summary = previewing ? controller?.result?.summary : undefined;
  const guardedClose = () => {
    if (!committing) close();
  };
  const num = (value: number) => formatNumber(value, regionConfig);

  const primary =
    status === 'done'
      ? { label: t('import.result.back'), onClick: backToList }
      : previewing
        ? {
            label: t('import.confirm', {
              count: summary?.rows_to_create ?? 0,
              n: num(summary?.rows_to_create ?? 0),
            }),
            onClick: () => controller?.confirm(),
            busy: committing,
            disabled: controller?.confirmDisabled ?? true,
          }
        : { label: t('import.confirmIdle'), onClick: () => undefined, disabled: true };

  return (
    <>
      <FullPageShell
        title={t('import.title')}
        size="wide"
        dirty={previewing}
        onClose={guardedClose}
        secondary={{
          label: status === 'done' ? tCommon('actions.close') : tCommon('actions.cancel'),
          // The footer's secondary bypasses the shell's dirty check.
          onClick: () => {
            if (status === 'preview') setDiscardOpen(true);
            else guardedClose();
          },
        }}
        primary={primary}
      >
        <div className="flex flex-col gap-6">
          <Card padded aria-labelledby="import-template-heading">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
              <div>
                <h2 id="import-template-heading" className="text-h2">
                  {t('import.template.title')}
                </h2>
                <p className="mt-1 text-text-secondary">{t('import.template.explanation')}</p>
                <p className="mt-1 text-text-secondary">{t('import.columnsCaption')}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full md:w-auto"
                onClick={() => downloadCsv('subject-import-template.csv', TEMPLATE)}
              >
                <DownloadIcon aria-hidden="true" />
                {t('import.template.download')}
              </Button>
            </div>
          </Card>

          <Card padded aria-labelledby="import-upload-heading">
            <h2 id="import-upload-heading" className="text-h2">
              {t('import.upload.title')}
            </h2>
            <p className="mt-1 mb-4 text-text-secondary">{t('import.upload.explanation')}</p>
            <BulkUploadPreview<SubjectUploadSummary, SubjectUploadResult>
              accept=".csv,.xlsx"
              maxFileSize={MAX_FILE_SIZE}
              validate={validate}
              commit={commit}
              hideConfirm
              onControllerChange={setController}
              renderSummary={() => null}
              renderDone={() => null}
            />
          </Card>

          {summary && summary.preview.length > 0 && (
            <Card aria-labelledby="import-preview-heading" className="overflow-hidden">
              <div className="flex flex-col gap-1 p-4 md:px-5">
                <h2 id="import-preview-heading" className="text-h2">
                  {t('import.preview.title')}
                </h2>
                <p className="font-medium">
                  {t('import.preview.willCreate', {
                    count: summary.rows_to_create,
                    n: num(summary.rows_to_create),
                  })}
                </p>
              </div>
              <div className="w-full overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-y border-border-subtle text-text-secondary">
                      {(['nameEn', 'nameBn', 'code'] as const).map((key) => (
                        <th key={key} scope="col" className="px-4 py-2 font-medium md:px-5">
                          {t(`fields.${key}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.preview.map((row) => (
                      <tr key={row.row} className="border-b border-border-subtle">
                        <td className="px-4 py-2 font-medium md:px-5">{row.name_en}</td>
                        <td className="px-4 py-2 md:px-5">{row.name_bn ?? '—'}</td>
                        <td className="px-4 py-2 md:px-5">{row.code}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="px-4 py-3 text-text-secondary md:px-5">
                {t('import.preview.shown', {
                  shown: formatNumber(summary.preview.length, regionConfig),
                  total: formatNumber(summary.rows_to_create, regionConfig),
                })}
              </p>
            </Card>
          )}

          {status === 'done' && controller?.commitResult && (
            <Card padded aria-labelledby="import-result-heading" className="flex flex-col gap-3">
              <h2 id="import-result-heading" className="text-h2">
                {t('import.result.title')}
              </h2>
              <p role="status">
                {t('import.result.created', {
                  count: controller.commitResult.success_count,
                  n: num(controller.commitResult.success_count),
                })}
              </p>
              <div>
                <Button type="button" variant="ghost" onClick={controller.reset}>
                  <RotateCcwIcon aria-hidden="true" />
                  {t('import.result.another')}
                </Button>
              </div>
            </Card>
          )}
        </div>
      </FullPageShell>
      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title={tCommon('fullPage.discardTitle')}
        description={tCommon('fullPage.discardDescription')}
        confirmLabel={tCommon('fullPage.discardConfirm')}
        cancelLabel={tCommon('fullPage.keepEditing')}
        tone="danger"
        onConfirm={guardedClose}
      />
    </>
  );
}

function ImportSubjectsPending() {
  const { t } = useTranslation('nav');
  return <RoutePending variant="form" label={t('routePending.label', { ns: 'nav' })} />;
}
