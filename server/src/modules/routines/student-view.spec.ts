import { describe, expect, it } from 'vitest';
import { filterForStudent } from './student-view';

const cell = (subject_id: string, period = 'p1') => ({ subject_id, period });
const run = (entries: ReturnType<typeof cell>[], chosen: string[] = [], programs: string[] = []) =>
  filterForStudent(entries, (e) => e.period, new Map([['hifz-subject', 'hifz']]), {
    chosenSubjectIds: new Set(chosen),
    programIds: new Set(programs),
  }).map((e) => e.subject_id);

describe('filterForStudent', () => {
  it('keeps only the chosen subject of a split period', () => {
    expect(run([cell('islam'), cell('hinduism')], ['hinduism'])).toEqual(['hinduism']);
  });

  it('shows everything when there is no recorded choice', () => {
    expect(run([cell('sports'), cell('library')])).toEqual(['sports', 'library']);
  });

  it('shows a program only to an enrolled student', () => {
    expect(run([cell('hifz-subject'), cell('library')])).toEqual(['library']);
    expect(run([cell('hifz-subject')], [], ['hifz'])).toEqual(['hifz-subject']);
  });

  it('a choice in one period does not hide another period', () => {
    expect(run([cell('islam'), cell('math', 'p2')], ['islam'])).toEqual(['islam', 'math']);
  });
});
