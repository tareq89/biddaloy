import { describe, it, expect } from 'vitest';
import { parseSpreadsheet } from './syllabus-bulk-upload.parser';

const csv = (...lines: string[]) => Buffer.from(lines.join('\n'));

describe('syllabus bulk upload parser', () => {
  it('reads rows with their file row numbers, skipping blank lines', async () => {
    const rows = await parseSpreadsheet(
      csv('class,subject,name', 'One,Math,Fractions', ',,', 'One,Math,Decimals'),
      'topics.csv',
    );
    expect(rows.map((r) => [r.rowNumber, r.values.name])).toEqual([
      [2, 'Fractions'],
      [4, 'Decimals'],
    ]);
    expect(rows[0].values.description).toBe('');
  });

  it('names the missing required columns', async () => {
    await expect(parseSpreadsheet(csv('class,name', 'One,x'), 'topics.csv')).rejects.toThrow(
      'Missing required columns: subject',
    );
  });

  it('refuses a file with no data rows', async () => {
    await expect(parseSpreadsheet(csv('class,subject,name'), 'topics.csv')).rejects.toThrow(
      'no data rows',
    );
  });

  it('refuses more than 2000 rows', async () => {
    const lines = Array.from({ length: 2001 }, (_, i) => `One,Math,Topic ${i}`);
    await expect(
      parseSpreadsheet(csv('class,subject,name', ...lines), 'topics.csv'),
    ).rejects.toThrow(/too many|2000/i);
  });
});
