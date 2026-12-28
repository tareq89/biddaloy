import { describe, expect, it, vi } from 'vitest';
import { RoutineSlotsService } from './routine-slots.service';

/** A guardian's slot list: each child's choices are applied to that child alone. */
describe('RoutineSlotsService.forFamily siblings', () => {
  const slot = (id: string, section_id: string, subject_id: string) => ({
    id,
    section_id,
    subject_id,
    weekday: 1,
    period_slot_id: 'p1',
    recurrence: 'WEEKLY',
    recurrence_offset: 0,
    valid_from: '2026-01-01',
    valid_to: null,
  });
  const slots = [
    slot('a-islam', 'a', 'islam'),
    slot('a-hindu', 'a', 'hindu'),
    slot('b-islam', 'b', 'islam'),
    slot('b-hindu', 'b', 'hindu'),
  ];

  async function shown(sections: [string, string[]][], choices: Record<string, string>) {
    const query = vi.fn(async (sql: string, params: any[]) =>
      sql.includes('student_subject_choices') && choices[params[1][0]]
        ? [{ subject_id: choices[params[1][0]] }]
        : [],
    );
    const service = Object.create(RoutineSlotsService.prototype);
    service.dataSource = { manager: { query } };
    const result = await service.forFamily(slots, 'tenant', new Map(sections), 'year');
    return result.map((s: { id: string }) => s.id);
  }

  it('keeps both classes when a sibling in the same section has no choice', async () => {
    expect(await shown([['a', ['one', 'two']]], { one: 'islam' })).toEqual(['a-islam', 'a-hindu']);
  });

  it('does not carry a choice into the other sibling section', async () => {
    expect(
      await shown(
        [
          ['a', ['one']],
          ['b', ['two']],
        ],
        { one: 'islam', two: 'hindu' },
      ),
    ).toEqual(['a-islam', 'b-hindu']);
  });
});
