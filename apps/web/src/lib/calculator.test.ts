import { describe, expect, it } from 'vitest';
import { calculate } from './calculator';

describe('calculate', () => {
  it.each([
    [7, '+', 3, 10],
    [7, '-', 3, 4],
    [7, '*', 3, 21],
    [7, '/', 2, 3.5],
  ] as const)('calculates %s %s %s', (left, operator, right, expected) => {
    expect(calculate(left, operator, right)).toBe(expected);
  });

  it('throws when dividing by zero', () => {
    expect(() => calculate(7, '/', 0)).toThrow('Cannot divide by zero');
  });
});
