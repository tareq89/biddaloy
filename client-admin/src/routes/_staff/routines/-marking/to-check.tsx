/** [103.7] Homework waiting for the teacher, under today's periods. */
import { Button, ErrorState, Skeleton } from '@biddaloy/ui/components';
import { useLocale, useTenantRegionConfig, useTranslation } from '@biddaloy/ui/i18n';
import { formatNumber } from '@biddaloy/ui/utils';
import { Link } from '@tanstack/react-router';

import { useHomeworkToCheck } from '../../../../dashboard/widgets/teacher/homework-to-check.widget';

export function ToCheck() {
  const { t } = useTranslation('routines');
  const { locale } = useLocale();
  const region = useTenantRegionConfig();
  const query = useHomeworkToCheck();

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface p-4">
      <h2 className="text-h2">{t('toCheck.title')}</h2>
      {query.isPending ? (
        <div aria-busy="true">
          <span className="sr-only">{t('toCheck.loading')}</span>
          <Skeleton className="h-14 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState
          message={t('toCheck.error')}
          retryLabel={t('myRoutine.error.retry')}
          onRetry={() => void query.refetch()}
        />
      ) : query.data.items.length === 0 ? (
        <p className="text-text-secondary">{t('toCheck.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {query.data.items.map((item) => (
            <li key={item.assignment_id} className="flex flex-col items-start gap-2">
              <span className="flex flex-col">
                <span className="font-semibold">{item.title}</span>
                <span className="text-caption text-text-secondary">
                  {item.class_name} {item.section_name} ·{' '}
                  {(locale === 'bn' && item.subject_name_bn) || item.subject_name_en} ·{' '}
                  {t('toCheck.submitted', {
                    submitted: formatNumber(item.submitted_count, region),
                  })}
                </span>
              </span>
              <Button variant="outline" className="h-11" asChild>
                <Link
                  to="/academics/homework/$homeworkId"
                  params={{ homeworkId: item.homework_id }}
                  search={{ assignment: item.assignment_id }}
                  aria-label={t('toCheck.viewLabel', { title: item.title })}
                >
                  {t('toCheck.view')}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
