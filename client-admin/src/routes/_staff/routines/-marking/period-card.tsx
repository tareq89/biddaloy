/** [66.3.01] One period: its planned lesson and the ✓ / ◐ / ✕ report (D3, D8, D35). */
import { Button, ConfirmDialog, LessonStatusGroup, StatusBadge } from '@biddaloy/ui/components';
import {
  useRemoveLessonDelivery,
  useUpsertLessonDelivery,
  type LessonDeliveryStatus,
} from '@biddaloy/ui/hooks';
import { useRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { formatTime } from '@biddaloy/ui/utils';
import { Link } from '@tanstack/react-router';
import { BookOpenIcon, Trash2Icon } from 'lucide-react';
import * as React from 'react';

import { NotTaughtDialog } from './not-taught-dialog';
import { periodState, type MarkingPeriod } from './types';

export interface PeriodCardProps {
  period: MarkingPeriod;
  date: string;
  sectionLabel: string;
  subjectLabel: string;
  roomLabel: string | null;
  coveringLabel?: string | undefined;
  canMakePlan: boolean;
  /** Prefill for the Give homework form; omitted when the viewer cannot assign. */
  homeworkSearch?: { class_id: string; section_id: string; subject_id: string } | undefined;
}

export function PeriodCard({
  period,
  date,
  sectionLabel,
  subjectLabel,
  roomLabel,
  coveringLabel,
  canMakePlan,
  homeworkSearch,
}: PeriodCardProps) {
  const { t } = useTranslation('routines');
  const config = useRegionConfig();
  const upsert = useUpsertLessonDelivery();
  const remove = useRemoveLessonDelivery();
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [removeOpen, setRemoveOpen] = React.useState(false);
  const groupRef = React.useRef<HTMLDivElement>(null);
  const removeButtonRef = React.useRef<HTMLButtonElement>(null);
  const state = periodState(period);
  const { delivery, lesson } = period;
  const periodText = t('agenda.periodLabel', { sequence: period.sequence });
  const timeText = `${formatTime(period.starts_at, config)} – ${formatTime(period.ends_at, config)}`;

  const base = {
    section_id: period.section.id,
    subject_id: period.subject.id,
    date,
    period_slot_id: period.period_slot_id,
  };
  // While saving show the picked value; on error `variables` is ignored and the
  // group falls back to the saved one.
  const value: LessonDeliveryStatus | null = upsert.isPending
    ? (upsert.variables?.status ?? null)
    : (delivery?.status ?? null);

  function pick(status: LessonDeliveryStatus) {
    // Not `disabled` while saving: a disabled radio drops keyboard focus to <body> (D12 wants it to stay).
    if (upsert.isPending || remove.isPending) return;
    remove.reset();
    if (status === 'NOT_TAUGHT') {
      upsert.reset();
      return setDialogOpen(true);
    }
    upsert.mutate({ ...base, status });
  }

  const badge =
    state === 'auto' ? (
      <StatusBadge
        tone="neutral"
        label={t(
          delivery?.reason === 'ON_LEAVE'
            ? 'marking.badge.autoLeave'
            : 'marking.badge.autoCancelled',
        )}
      />
    ) : state === 'noPlan' ? (
      <StatusBadge tone="neutral" label={t('marking.badge.noPlan')} />
    ) : state === 'reported' ? (
      <StatusBadge tone="success" label={t('marking.badge.reported')} />
    ) : (
      <StatusBadge tone="warning" label={t('marking.badge.pending')} />
    );

  const lessonNote =
    state === 'auto' || delivery?.status === 'NOT_TAUGHT'
      ? `${t('marking.lessonMoved')} — ${t('marking.lessonMovedBody')}`
      : delivery?.status === 'PARTLY'
        ? t('marking.sameLesson')
        : null;

  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-label text-text-secondary">
          {t('marking.periodLine', { period: periodText, time: timeText })}
        </p>
        {badge}
      </div>
      <div className="flex flex-col gap-1">
        <p>
          <span className="font-semibold">{sectionLabel}</span> ·{' '}
          <span className="font-semibold">{subjectLabel}</span>
          {roomLabel ? ` · ${roomLabel}` : ''}
        </p>
        {coveringLabel && <StatusBadge tone="info" label={coveringLabel} />}
      </div>

      {lesson && (
        <div className="flex flex-col gap-1 border-s-4 border-border-functional ps-3">
          <p className="text-caption text-text-secondary">{t('marking.todaysLesson')}</p>
          <p className="font-semibold">
            {t('marking.lessonLine', { no: lesson.number, title: lesson.title })}
          </p>
          <p className="text-caption text-text-secondary">
            {t('marking.lessonPeriods', { done: lesson.part, total: lesson.of })}
          </p>
          {lessonNote && <p className="text-caption text-text-secondary">{lessonNote}</p>}
        </div>
      )}

      {state === 'auto' && (
        <p className="text-body">
          {t(
            delivery?.reason === 'ON_LEAVE' ? 'marking.autoLeaveBody' : 'marking.autoCancelledBody',
          )}
        </p>
      )}

      {state === 'noPlan' && (
        <>
          <p className="text-body">{t('marking.noPlanBody', { subject: subjectLabel })}</p>
          {canMakePlan && (
            <Button variant="outline" className="h-14 w-full md:h-11 md:w-fit" asChild>
              <Link to="/academics/syllabus" search={{ tab: 'plans', new: 1 }}>
                {t('marking.makePlan')}
              </Link>
            </Button>
          )}
        </>
      )}

      {(state === 'left' || state === 'reported') && (
        <div className="flex flex-col gap-2">
          <div ref={groupRef} aria-busy={upsert.isPending}>
            <LessonStatusGroup
              value={value}
              onChange={pick}
              labels={{
                TAUGHT: t('marking.status.taught'),
                PARTLY: t('marking.status.partly'),
                NOT_TAUGHT: t('marking.status.notTaught'),
              }}
              groupLabel={t('marking.statusGroupLabel', {
                period: periodText,
                section: sectionLabel,
                subject: subjectLabel,
              })}
              disabled={!period.can_mark}
            />
          </div>
          {upsert.isError && (
            <p role="alert" className="text-caption text-status-overdue-fg">
              {t('marking.saveFailed')}
            </p>
          )}
          {!period.can_mark ? (
            <p className="text-caption text-text-secondary">{t('marking.windowClosed')}</p>
          ) : delivery ? (
            <p className="text-caption text-text-secondary">
              {t('marking.reportedAt', { time: formatTime(delivery.recorded_at, config) })}
            </p>
          ) : null}
          {remove.isError && (
            <p role="alert" className="text-caption text-status-overdue-fg">
              {t('marking.remove.failed')}
            </p>
          )}
          {period.can_mark && delivery && !delivery.auto && (
            <Button
              ref={removeButtonRef}
              type="button"
              variant="ghost"
              className="h-11 w-full text-destructive md:w-fit"
              disabled={upsert.isPending || remove.isPending}
              onClick={() => setRemoveOpen(true)}
            >
              <Trash2Icon aria-hidden />
              {t('marking.remove.action')}
            </Button>
          )}
        </div>
      )}

      {homeworkSearch && !period.cancelled && (
        <Button variant="outline" className="h-11 w-full md:w-fit" asChild>
          <Link to="/academics/homework/new" search={homeworkSearch}>
            <BookOpenIcon aria-hidden />
            {t('marking.giveHomework')}
          </Link>
        </Button>
      )}

      {delivery && (
        <ConfirmDialog
          open={removeOpen}
          onOpenChange={(next) => {
            if (remove.isPending) return;
            setRemoveOpen(next);
            // No DialogTrigger, so Radix cannot send focus back by itself.
            if (!next) setTimeout(() => removeButtonRef.current?.focus(), 0);
          }}
          title={t('marking.remove.title')}
          description={t('marking.remove.body', {
            section: sectionLabel,
            subject: subjectLabel,
            period: periodText,
          })}
          confirmLabel={t('marking.remove.confirm')}
          busy={remove.isPending}
          onConfirm={() =>
            remove.mutate(delivery.id, {
              onSettled: () => {
                setRemoveOpen(false);
                // The Remove button unmounts with the record: keep focus on the card.
                setTimeout(() => {
                  groupRef.current?.querySelector<HTMLElement>('[role="radio"]')?.focus();
                }, 0);
              },
            })
          }
        />
      )}

      <NotTaughtDialog
        open={dialogOpen}
        onOpenChange={(next) => {
          upsert.reset(); // drop a stale error from an earlier pick or a cancelled try
          setDialogOpen(next);
        }}
        section={sectionLabel}
        subject={subjectLabel}
        period={periodText}
        lessonTitle={lesson?.title ?? ''}
        pending={upsert.isPending}
        error={upsert.isError}
        onCloseFocus={() => {
          // The group is disabled while saving; wait a tick so it is enabled again.
          setTimeout(() => {
            const radios = groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]');
            radios?.[radios.length - 1]?.focus(); // ✕ is last
          }, 0);
        }}
        onSubmit={(input) =>
          upsert.mutate(
            {
              ...base,
              status: 'NOT_TAUGHT',
              reason: input.reason,
              ...(input.note ? { note: input.note } : {}),
            },
            { onSuccess: () => setDialogOpen(false) },
          )
        }
      />
    </article>
  );
}
