import type { SyllabusTopic } from '@biddaloy/ui/hooks';
import { cleanupTestState, renderWithProviders } from '@biddaloy/ui/test';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LessonFormDialog } from './lesson-form-dialog';

describe('LessonFormDialog topic', () => {
  afterEach(async () => {
    await cleanupTestState();
  });

  it('clears the topic, and saves the lesson without one', async () => {
    const onSubmit = vi.fn();
    const { user } = renderWithProviders(
      <LessonFormDialog
        open
        onOpenChange={vi.fn()}
        lesson={{ id: 'l1', title: 'Adding', periods: 2, topic_id: 't1' }}
        topics={[{ id: 't1', name: 'Fractions' } as SyllabusTopic]}
        isPending={false}
        onSubmit={onSubmit}
      />,
      { tenantId: 'tenant-1', role: 'ADMIN', locale: 'en' },
    );

    await user.click(await screen.findByRole('button', { name: 'Remove topic' }));
    expect(screen.queryByRole('button', { name: 'Remove topic' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSubmit).toHaveBeenCalledWith({ id: 'l1', title: 'Adding', periods: 2 });
  });
});
