import type { Subject } from '@biddaloy/ui/hooks';
import type { Meta, StoryObj } from '@storybook/react-vite';

import { SubjectFormDialog } from './-subject-form-dialog';

const meta: Meta<typeof SubjectFormDialog> = {
  component: SubjectFormDialog,
  args: { onOpenChange: () => undefined, onSaved: () => undefined },
};
export default meta;

type Story = StoryObj<typeof SubjectFormDialog>;

export const Add: Story = {};

export const Edit: Story = {
  args: {
    subject: {
      id: 'sub-1',
      name_en: 'Mathematics',
      name_bn: 'গণিত',
      code: 'MATH',
      is_active: true,
    } as Subject,
  },
};
