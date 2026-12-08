import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from './csv';

describe('A15 · CSV', () => {
  it('reads a plain table', () => {
    expect(parseCsv('name,phone\nRahul,+919876543210\n')).toEqual([['name', 'phone'], ['Rahul', '+919876543210']]);
  });

  it('keeps commas, quotes and newlines inside quoted fields', () => {
    const rows = parseCsv('name,note\n"Mehta, Priya","said ""call me"" tomorrow"\n"Two\nlines",ok\n');
    expect(rows[1]).toEqual(['Mehta, Priya', 'said "call me" tomorrow']);
    expect(rows[2]).toEqual(['Two\nlines', 'ok']);
  });

  it('survives a BOM and CRLF, as Excel writes them', () => {
    expect(parseCsv('﻿name,phone\r\nRahul,123\r\n')).toEqual([['name', 'phone'], ['Rahul', '123']]);
  });

  it('keeps empty cells rather than collapsing columns', () => {
    expect(parseCsv('a,b,c\n1,,3\n')[1]).toEqual(['1', '', '3']);
  });

  it('round-trips values that need quoting', () => {
    const csv = toCsv(['name', 'note'], [{ name: 'Mehta, Priya', note: 'said "hi"' }]);
    expect(parseCsv(csv)[1]).toEqual(['Mehta, Priya', 'said "hi"']);
  });
});
