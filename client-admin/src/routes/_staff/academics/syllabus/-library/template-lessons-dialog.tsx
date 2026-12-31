/**
 * The lessons of one library template, with "Copy to my plan" for SYLLABUS_MANAGE holders.
 * STUDY_PLAN_TEMPLATE_MANAGE holders also add, edit, remove and reorder them; Save replaces the
 * whole list (`PATCH /study-plan-templates/:id`). Plans already copied keep their own lessons.
 */
import { STUDY_PLAN_LIMITS } from '@biddaloy/shared';
import { ApiError } from '@biddaloy/ui/api';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorState,
  ReorderButtons,
  Skeleton,
} from '@biddaloy/ui/components';
import {
  useStudyPlanTemplate,
  useUpdateStudyPlanTemplate,
  type StudyPlanLesson,
} from '@biddaloy/ui/hooks';
import { useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { formatNumber } from '@biddaloy/ui/utils';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import * as React from 'react';

import { LessonFormDialog } from '../../study-plans/-detail/lesson-form-dialog';

export function TemplateLessonsDialog({
  id,
  name,
  onClose,
  onCopy,
  editable = false,
}: {
  id: string;
  name: string;
  onClose: () => void;
  /** Omitted for a viewer without SYLLABUS_MANAGE. */
  onCopy?: (() => void) | undefined;
  /** Viewer holds STUDY_PLAN_TEMPLATE_MANAGE. */
  editable?: boolean;
}) {
  const { t } = useTranslation('studyPlans');
  const { t: tCommon } = useTranslation('common');
  const regionConfig = useTenantRegionConfig();
  const query = useStudyPlanTemplate(id);
  const update = useUpdateStudyPlanTemplate();
  // Null until the first change.
  const [draft, setDraft] = React.useState<StudyPlanLesson[] | null>(null);
  // The version the draft started from: a background refetch must not move it.
  const baseVersion = React.useRef<string>(undefined);
  if (!draft) baseVersion.current = query.data?.updated_at;
  const [form, setForm] = React.useState<{ lesson?: StudyPlanLesson } | null>(null);
  const lessons: StudyPlanLesson[] = draft ?? query.data?.lessons ?? [];
  const num = (n: number) => formatNumber(n, regionConfig);

  function move(from: number, to: number) {
    const next = [...lessons];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    setDraft(next);
  }

  function submitLesson(lesson: StudyPlanLesson) {
    setDraft(
      form?.lesson ? lessons.map((l) => (l.id === lesson.id ? lesson : l)) : [...lessons, lesson],
    );
    setForm(null);
  }

  function save() {
    if (!draft) return;
    update.mutate(
      {
        id,
        input: { lessons: draft, ...(baseVersion.current && { updated_at: baseVersion.current }) },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !update.isPending && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
        </DialogHeader>
        {editable && <p className="text-text-secondary">{t('templateLessons.note')}</p>}
        {query.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : query.isError ? (
          <ErrorState
            message={t('library.lessonsError')}
            retryLabel={tCommon('actions.retry')}
            onRetry={() => void query.refetch()}
          />
        ) : (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable region must be keyboard-reachable (axe scrollable-region-focusable)
          <ol tabIndex={0} className="max-h-[60vh] divide-y divide-border-subtle overflow-y-auto">
            {lessons.map((lesson, index) => (
              <li key={lesson.id} className="flex items-start gap-3 py-2">
                <span className="w-8 shrink-0 text-end text-text-secondary tabular-nums">
                  {formatNumber(index + 1, regionConfig)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{lesson.title}</p>
                  {lesson.notes && (
                    <p className="text-caption text-text-secondary">{lesson.notes}</p>
                  )}
                </div>
                <span className="shrink-0 tabular-nums">{num(lesson.periods)}</span>
                {editable && (
                  <div className="flex shrink-0 items-center">
                    <ReorderButtons
                      index={index}
                      count={lessons.length}
                      onMove={(from, to) => !update.isPending && move(from, to)}
                      upLabel={t('detail.moveUp', { title: lesson.title })}
                      downLabel={t('detail.moveDown', { title: lesson.title })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      iconOnly
                      className="size-11 text-text-secondary md:size-9"
                      aria-label={`${t('lesson.edit')}: ${lesson.title}`}
                      disabled={update.isPending}
                      onClick={() => setForm({ lesson })}
                    >
                      <PencilIcon aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      iconOnly
                      className="size-11 text-destructive md:size-9"
                      aria-label={`${t('lesson.delete')}: ${lesson.title}`}
                      disabled={update.isPending}
                      onClick={() => setDraft(lessons.filter((l) => l.id !== lesson.id))}
                    >
                      <Trash2Icon aria-hidden />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {editable && query.data && (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full md:h-9 md:w-fit"
            disabled={update.isPending || lessons.length >= STUDY_PLAN_LIMITS.maxLessons}
            onClick={() => setForm({})}
          >
            <PlusIcon aria-hidden />
            {t('detail.addLesson')}
          </Button>
        )}
        {update.isError && (
          <p role="alert" className="text-destructive">
            {t(
              update.error instanceof ApiError &&
                update.error.details?.code === 'STUDY_PLAN_TEMPLATE_STALE'
                ? 'templateLessons.stale'
                : 'templateLessons.saveFailed',
            )}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {tCommon('actions.close')}
            </Button>
          </DialogClose>
          {/* Copy takes the saved list, so unsaved changes are saved first. */}
          {onCopy && (
            <Button type="button" disabled={!!draft} onClick={onCopy}>
              {t('library.actions.copyToMine')}
            </Button>
          )}
          {editable && (
            <Button type="button" disabled={!draft} loading={update.isPending} onClick={save}>
              {tCommon('actions.save')}
            </Button>
          )}
        </DialogFooter>
        {editable && (
          <LessonFormDialog
            open={form !== null}
            onOpenChange={(open) => !open && setForm(null)}
            lesson={form?.lesson}
            topics={[]}
            hideTopic
            isPending={false}
            onSubmit={submitLesson}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
