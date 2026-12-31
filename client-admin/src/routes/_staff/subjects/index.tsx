/**
 * The school's subject list: add, edit and delete a subject. A class picks
 * from this list on its own Subjects tab (`classes/-attach-subject-dialog.tsx`).
 */
import { Permission } from '@biddaloy/shared';
import { StatusBadge, type DataTableColumn } from '@biddaloy/ui/components';
import {
  allSubjectsQueryOptions,
  useAllSubjects,
  useHasPermission,
  type Subject,
} from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';
import { ListShell } from '@biddaloy/ui/shells';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { BookOpenIcon, PlusIcon, UploadIcon } from 'lucide-react';
import * as React from 'react';
import { z } from 'zod';

import { useLandingFlag } from '../-use-landing-flag';
import { loadRouteNamespaces, swallowUnlessOffline } from '../../../route-loaders';

import { DeleteSubjectDialog } from './-delete-subject-dialog';
import { SubjectFormDialog } from './-subject-form-dialog';

export const Route = createFileRoute('/_staff/subjects/')({
  validateSearch: z.object({
    new: z.coerce.string().optional().catch(undefined),
  }),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(allSubjectsQueryOptions()).catch(swallowUnlessOffline),
      loadRouteNamespaces('subjects', 'common'),
    ]),
  component: SubjectsListPage,
});

function SubjectsListPage() {
  const { t } = useTranslation('subjects');
  const navigate = useNavigate();
  const canManage = useHasPermission(Permission.CLASS_MANAGE);
  const subjectsQuery = useAllSubjects();
  const subjects = subjectsQuery.data ?? [];

  const [createOpen, setCreateOpen] = useLandingFlag('new', canManage);
  const [editing, setEditing] = React.useState<Subject | null>(null);
  const [deleting, setDeleting] = React.useState<Subject | null>(null);

  const columns: DataTableColumn<Subject>[] = [
    {
      id: 'name_en',
      header: t('fields.nameEn'),
      accessorFn: (row) => <span className="font-medium">{row.name_en}</span>,
      card: 'title',
    },
    {
      id: 'name_bn',
      header: t('fields.nameBn'),
      accessorFn: (row) => row.name_bn || '—',
      card: 'subtitle',
    },
    {
      id: 'code',
      header: t('fields.code'),
      accessorFn: (row) => row.code,
      card: 'subtitle',
    },
    {
      id: 'status',
      header: t('columnStatus'),
      accessorFn: (row) => (
        <StatusBadge
          tone={row.is_active ? 'success' : 'neutral'}
          label={row.is_active ? t('active') : t('inactive')}
        />
      ),
      card: 'badge',
    },
  ];

  return (
    <>
      <ListShell
        title={t('title')}
        subtitle={t('subtitle')}
        actions={[
          {
            id: 'add',
            helpId: 'academics.subjects.action.add',
            label: t('add'),
            priority: 'primary',
            icon: <PlusIcon />,
            onClick: () => setCreateOpen(true),
            allowed: canManage,
          },
          {
            id: 'import',
            helpId: 'academics.subjects.action.import',
            label: t('import.action'),
            priority: 'secondary',
            icon: <UploadIcon />,
            onClick: () => void navigate({ to: '/subjects/import' }),
            allowed: canManage,
          },
        ]}
        tableId="subjects-list"
        caption={t('title')}
        columns={columns}
        data={subjects}
        getRowId={(row) => row.id}
        sorting={null}
        onSortingChange={() => undefined}
        totalCount={subjects.length}
        paginated={false}
        rowActions={(row) => [
          {
            intent: 'edit',
            label: t('edit'),
            allowed: canManage,
            onClick: () => setEditing(row),
          },
          {
            intent: 'delete',
            label: t('delete'),
            allowed: canManage,
            onClick: () => setDeleting(row),
          },
        ]}
        loading={subjectsQuery.isLoading}
        isFetching={subjectsQuery.isFetching}
        {...(subjectsQuery.isError ? { error: t('loadError') } : {})}
        emptyState={{
          icon: <BookOpenIcon />,
          title: t('emptyTitle'),
          explanation: t('emptyText'),
        }}
      />

      {canManage && createOpen && (
        <SubjectFormDialog onOpenChange={setCreateOpen} onSaved={() => setCreateOpen(false)} />
      )}
      {editing && (
        <SubjectFormDialog
          subject={editing}
          onOpenChange={(open) => !open && setEditing(null)}
          onSaved={() => setEditing(null)}
        />
      )}
      {deleting && (
        <DeleteSubjectDialog
          subject={deleting}
          onOpenChange={(open) => !open && setDeleting(null)}
          onDeleted={() => setDeleting(null)}
        />
      )}
    </>
  );
}
