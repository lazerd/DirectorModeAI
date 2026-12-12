import { describe, expect, test } from 'vitest';
import { sampleHint, type SampleTask } from './demo/hint';

const CHRIS = 'chris', MORGAN = 'morgan', PAT = 'pat';
const tasks = (recDone: boolean, planDone: boolean): SampleTask[] => [
  { ownerId: CHRIS, ownerName: 'Chris Walker', done: recDone, sourceKey: 'readiness:gm_recommendation' },
  { ownerId: MORGAN, ownerName: 'Morgan Ellis', done: planDone, sourceKey: 'readiness:funding_plan' },
];

describe('the sample assignments hint speaks to whoever is acting', () => {
  test('Chris with his recommendation missing', () => {
    expect(sampleHint(CHRIS, tasks(false, false))!.text).toBe('Your recommendation is still missing. Open your assignment below to attach the sample recommendation.');
  });
  test('after Chris finishes, Morgan is named', () => {
    expect(sampleHint(CHRIS, tasks(true, false))!.text).toBe('Morgan Ellis still needs to attach the funding plan. Switch to Morgan at the top of the page to complete the packet.');
  });
  test('the mirror for Morgan', () => {
    expect(sampleHint(MORGAN, tasks(false, false))!.text).toBe('Your funding plan is still missing. Open your assignment below to attach the sample funding plan.');
    expect(sampleHint(MORGAN, tasks(false, true))!.text).toBe('Chris Walker still needs to attach the recommendation. Switch to Chris at the top of the page to complete the packet.');
  });
  test('anyone else is told whom to switch to', () => {
    expect(sampleHint(PAT, tasks(false, false))!.text).toBe('Chris Walker still needs to attach the recommendation and Morgan Ellis the funding plan. Switch to Chris or Morgan at the top of the page to attach them.');
    expect(sampleHint(PAT, tasks(true, false))!.text).toMatch(/^Morgan Ellis still needs/);
  });
  test('both done: reset', () => {
    expect(sampleHint(CHRIS, tasks(true, true))).toEqual({ text: 'Both papers are attached. Reset the sample to try again.', reset: true });
    expect(sampleHint(PAT, tasks(true, true))!.reset).toBe(true);
  });
  test('no sample tasks: no hint', () => {
    expect(sampleHint(PAT, [])).toBeNull();
  });
});
