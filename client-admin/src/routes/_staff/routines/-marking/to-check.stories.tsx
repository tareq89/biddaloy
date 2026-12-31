import { setActiveRole } from '@biddaloy/ui/api';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { http, HttpResponse } from 'msw';

import { withMemoryRouter } from '../../../../../../ui/.storybook/router-decorator';

import { ToCheck } from './to-check';

setActiveRole('TEACHER');

const URL = '/api/v1/dashboard/widgets/homework-to-check';

const meta: Meta<typeof ToCheck> = {
  title: 'Routines/ToCheck',
  component: ToCheck,
  decorators: [withMemoryRouter(['/routines/my'])],
};

export default meta;
type Story = StoryObj<typeof ToCheck>;

export const Waiting: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get(URL, () =>
          HttpResponse.json({
            total_submitted: 4,
            assignment_count: 1,
            items: [
              {
                homework_id: 'hw-1',
                assignment_id: 'as-1',
                title: 'অনুশীলনী ৩.২',
                class_name: '৬ষ্ঠ',
                section_name: 'ক',
                subject_name_en: 'Maths',
                subject_name_bn: 'গণিত',
                submitted_count: 4,
              },
            ],
          }),
        ),
      ],
    },
  },
};

export const Empty: Story = {
  parameters: {
    msw: {
      handlers: [
        http.get(URL, () =>
          HttpResponse.json({ total_submitted: 0, assignment_count: 0, items: [] }),
        ),
      ],
    },
  },
};
