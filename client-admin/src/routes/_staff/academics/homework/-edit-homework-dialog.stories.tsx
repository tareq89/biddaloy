import { HomeworkGradingMode } from '@biddaloy/shared';
import type { Meta, StoryObj } from '@storybook/react-vite';

import { EditHomeworkDialog } from './-edit-homework-dialog';

const meta: Meta<typeof EditHomeworkDialog> = {
  title: 'Homework/EditHomeworkDialog',
  component: EditHomeworkDialog,
  args: {
    homework: {
      id: 'hw-1',
      subject_id: 'subject-1',
      class_id: 'class-1',
      title: 'Exercise 3.2',
      description: 'Questions 1 to 10',
      grading_mode: HomeworkGradingMode.TICK,
      attachments: [],
      created_at: '2026-10-06T00:00:00.000Z',
    },
    gradingLocked: false,
    onClose: () => undefined,
    onSaved: () => undefined,
  },
};
export default meta;
type Story = StoryObj<typeof EditHomeworkDialog>;

export const Open: Story = {};
export const GradingLocked: Story = { args: { gradingLocked: true } };
