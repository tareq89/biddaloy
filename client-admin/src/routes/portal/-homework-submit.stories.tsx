import type { Meta, StoryObj } from '@storybook/react-vite';

import { HomeworkSubmit } from './-homework-submit';

const item = {
  assignment_id: 'as-1',
  title: 'Exercise 3.2',
  description: null,
  subject_name_en: 'Mathematics',
  subject_name_bn: 'গণিত',
  assigned_date: '2026-10-06',
  due_date: '2026-10-09',
  submission_id: null,
  file_names: [],
  checked: false,
};

const meta: Meta<typeof HomeworkSubmit> = {
  title: 'Portal/HomeworkSubmit',
  component: HomeworkSubmit,
  args: { item, studentId: 'student-1', today: '2026-10-07' },
};
export default meta;
type Story = StoryObj<typeof HomeworkSubmit>;

export const NotSent: Story = {};
export const Sent: Story = {
  args: { item: { ...item, submission_id: 's-1', file_names: ['a.jpg', 'b.jpg'] } },
};
export const Checked: Story = {
  args: { item: { ...item, submission_id: 's-1', file_names: ['a.jpg'], checked: true } },
};
export const PastDue: Story = { args: { today: '2026-10-10' } };
