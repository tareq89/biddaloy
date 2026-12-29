/**
 * The school's designations (job titles). A staff member's Promote dialog and
 * the staff list filter pick from this list.
 */
import { Permission } from '@biddaloy/shared';
import { ApiError } from '@biddaloy/ui/api';
import { StatusBadge, type DataTableColumn } from '@biddaloy/ui/components';
import {
  designationsQueryOptions,
  designationTitle,
  useDeleteDesignation,
  useDesignations,
  useHasPermission,
  type Designation,
} from '@biddaloy/ui/hooks';
import { useLocale, useTranslation } from '@biddaloy/ui/i18n';
import { ListShell } from '@biddaloy/ui/shells';
import { createFileRoute } from '@tanstack/react-router';
import { IdCardIcon, PlusIcon } from 'lucide-react';
import * as React from 'react';
import { z } from 'zod';

import { useLandingFlag } from '../-use-landing-flag';
import { loadRouteNamespaces, swallowUnlessOffline } from '../../../route-loaders';
import { DangerConfirmDialog } from '../classes/-dialog-kit';

import { DesignationFormDialog } from './-designation-form-dialog';

export const Route = createFileRoute('/_staff/staff/designations')({
  validateSearch: z.object({
    new: z.coerce.string().optional().catch(undefined),
  }),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(designationsQueryOptions()).catch(swallowUnlessOffline),
      loadRouteNamespaces('staff', 'common'),
    ]),
  component: DesignationsPage,
});

function DesignationsPage() {
  const { t } = useTranslation('staff');
  const canManage = useHasPermission(Permission.STAFF_HR_MANAGE);
  const query = useDesignations();
  const rows = query.data ?? [];

  const [createOpen, setCreateOpen] = useLandingFlag('new', canManage);
  const [editing, setEditing] = React.useState<Designation | null>(null);
  const [deleting, setDeleting] = React.useState<Designation | null>(null);

  const columns: DataTableColumn<Designation>[] = [
    {
      id: 'title_en',
      header: t('designations.titleEn'),
      accessorFn: (row) => <span className="font-medium">{row.title_en}</span>,
      card: 'title',
    },
    {
      id: 'title_bn',
      header: t('designations.titleBn'),
      accessorFn: (row) => row.title_bn || '—',
      card: 'subtitle',
    },
    {
      id: 'kind',
      header: t('designations.kind'),
      accessorFn: (row) => (
        <StatusBadge
          tone={row.is_teaching ? 'info' : 'neutral'}
          label={row.is_teaching ? t('designations.teaching') : t('designations.nonTeaching')}
        />
      ),
      card: 'badge',
    },
  ];

  return (
    <>
      <ListShell
        title={t('designations.title')}
        subtitle={t('designations.subtitle')}
        actions={[
          {
            id: 'add',
            helpId: 'people.staff.action.addDesignation',
            label: t('designations.add'),
            priority: 'primary',
            icon: <PlusIcon />,
            onClick: () => setCreateOpen(true),
            allowed: canManage,
          },
        ]}
        tableId="designations-list"
        caption={t('designations.title')}
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        sorting={null}
        onSortingChange={() => undefined}
        totalCount={rows.length}
        paginated={false}
        rowActions={(row) => [
          {
            intent: 'edit',
            label: t('designations.edit'),
            allowed: canManage,
            onClick: () => setEditing(row),
          },
          {
            intent: 'delete',
            label: t('designations.delete'),
            allowed: canManage,
            onClick: () => setDeleting(row),
          },
        ]}
        loading={query.isLoading}
        isFetching={query.isFetching}
        {...(query.isError ? { error: t('designations.loadError') } : {})}
        emptyState={{
          icon: <IdCardIcon />,
          title: t('designations.emptyTitle'),
          explanation: t('designations.emptyText'),
        }}
      />

      {canManage && createOpen && (
        <DesignationFormDialog onOpenChange={setCreateOpen} onSaved={() => setCreateOpen(false)} />
      )}
      {editing && (
        <DesignationFormDialog
          designation={editing}
          onOpenChange={(open) => !open && setEditing(null)}
          onSaved={() => setEditing(null)}
        />
      )}
      {deleting && <DeleteDesignation designation={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function DeleteDesignation({
  designation,
  onClose,
}: {
  designation: Designation;
  onClose: () => void;
}) {
  const { t } = useTranslation('staff');
  const { locale } = useLocale();
  const remove = useDeleteDesignation();
  const inUse =
    remove.error instanceof ApiError && remove.error.details?.code === 'DESIGNATION_IN_USE';
  return (
    <DangerConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('designations.delete')}
      description={t('designations.deleteText', { name: designationTitle(designation, locale) })}
      error={
        remove.isError
          ? inUse
            ? t('designations.inUse')
            : t('designations.deleteError')
          : undefined
      }
      confirmLabel={t('designations.delete')}
      busy={remove.isPending}
      onConfirm={() => remove.mutate(designation.id, { onSuccess: onClose })}
      helpId="people.staff.action.deleteDesignation"
    />
  );
}
