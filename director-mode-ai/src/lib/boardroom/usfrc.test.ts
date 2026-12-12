import { expect, test } from 'vitest';
import { deptHint, guessCategory, mappingConflict } from './usfrc';

test('swim lessons map to aquatics, tennis lessons to racquets', () => {
  expect(guessCategory('Swim Team & Lessons', 'pl')).toBe('aquatics_rev');
  expect(guessCategory('Tennis Lessons & Programs', 'pl')).toBe('racquets_rev');
  expect(guessCategory('Pool Chemicals & Supplies', 'pl')).toBe('aquatics_exp');
});

test('a department mapping that contradicts the account name is flagged', () => {
  expect(deptHint('Swim Team & Lessons')).toBe('aquatics');
  expect(deptHint('Tennis Lessons & Programs')).toBe('racquets');
  expect(deptHint('Swim & Tennis Camp')).toBeNull();
  expect(deptHint('Membership Dues')).toBeNull();
  expect(mappingConflict('Swim Team & Lessons', 'racquets_rev')).toMatch(/aquatics/);
  expect(mappingConflict('Swim Team & Lessons', 'aquatics_rev')).toBeNull();
  expect(mappingConflict('Lifeguard wages', 'payroll')).toBeNull();
  expect(mappingConflict('Snack Bar Sales', 'aquatics_rev')).toMatch(/food & beverage/);
  expect(mappingConflict('Pool Chemicals & Supplies', 'racquets_exp')).toMatch(/aquatics/);
});
