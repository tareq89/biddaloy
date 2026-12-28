import { describe, expect, it } from 'vitest';
import { initialsOf, teacherLabel } from './teacher-name';

describe('initialsOf', () => {
  it('takes the first letter of each word', () => {
    expect(initialsOf('Muhammed Tareq Aziz')).toBe('MTA');
    expect(initialsOf('md. rahim uddin')).toBe('MRU');
  });

  it('gives nothing for a name not written in English letters', () => {
    expect(initialsOf('রহিম উদ্দিন')).toBeNull();
    expect(initialsOf('   ')).toBeNull();
  });
});

describe('teacherLabel', () => {
  it('shows the full name unless short names are on', () => {
    expect(teacherLabel('Rahim Uddin', 'RU', undefined)).toBe('Rahim Uddin');
  });

  it("prefers the admin's abbreviation, even for a Bangla name", () => {
    expect(teacherLabel('রহিম উদ্দিন', 'RU', 'SHORT')).toBe('RU');
    expect(teacherLabel('Rahim Uddin', null, 'SHORT')).toBe('RU');
    expect(teacherLabel('রহিম উদ্দিন', null, 'SHORT')).toBe('রহিম উদ্দিন');
  });
});
