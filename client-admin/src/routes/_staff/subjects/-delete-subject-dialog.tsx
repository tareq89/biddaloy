/**
 * Delete one subject. The server refuses (409 `SUBJECT_IN_USE`) while anything
 * is linked to it, so the dialog names what is linked instead of deleting.
 */
import { ApiError } from '@biddaloy/ui/api';
import { useDeleteSubject, type Subject } from '@biddaloy/ui/hooks';
import { useTranslation } from '@biddaloy/ui/i18n';

import { DangerConfirmDialog } from '../classes/-dialog-kit';

/** Table names from the 409's `details.dependents` that have their own word. */
const KINDS: Record<string, string> = {
  class_subjects: 'classes',
  teacher_class_sections: 'teachers',
  homework: 'homework',
  routine_slots: 'routines',
  syllabus_topics: 'syllabus',
  study_plans: 'syllabus',
  attendance_sessions: 'attendance',
  exam_schedules: 'exams',
};

function linkedKinds(details: Record<string, unknown>): string[] {
  const kinds = Object.keys(details.dependents ?? {}).map((k) => KINDS[k] ?? 'other');
  if (Number(details.exam_components_count) > 0 || Number(details.marks_count) > 0) {
    kinds.push('exams');
  }
  return kinds.length > 0 ? [...new Set(kinds)] : ['other'];
}

export interface DeleteSubjectDialogProps {
  subject: Subject;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}

export function DeleteSubjectDialog({
  subject,
  onOpenChange,
  onDeleted,
}: DeleteSubjectDialogProps) {
  const { t, i18n } = useTranslation('subjects');
  const deleteSubject = useDeleteSubject();

  let error: string | undefined;
  if (deleteSubject.error instanceof ApiError && deleteSubject.error.statusCode === 409) {
    const kinds = linkedKinds(deleteSubject.error.details ?? {});
    error = t('deleteBlocked', {
      kinds: new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
        kinds.map((kind) => t(`kinds.${kind}`)),
      ),
    });
  } else if (deleteSubject.isError) {
    error = t('deleteError');
  }

  return (
    <DangerConfirmDialog
      open
      onOpenChange={onOpenChange}
      title={t('delete')}
      description={t('deleteDescription', { name: subject.name_en })}
      error={error}
      confirmLabel={t('deleteConfirm')}
      busy={deleteSubject.isPending}
      onConfirm={() => deleteSubject.mutate(subject.id, { onSuccess: onDeleted })}
      helpId="academics.subjects.action.delete"
    />
  );
}
