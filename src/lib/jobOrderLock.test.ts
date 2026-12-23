import { describe, expect, it } from 'vitest';
import type { Job } from '../types';
import { duplicateJob, isJobOrderLocked, setJobOrderLocked } from './storage';

function stubJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'j1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    client: { name: 'Test', ref: '', phone: '', address: '', notes: '' },
    settings: {} as Job['settings'],
    materials: [],
    edgingMaterials: [],
    masonite: {} as Job['masonite'],
    plasticKickplate: {} as Job['plasticKickplate'],
    runnerPrices: {} as Job['runnerPrices'],
    hingePrices: {} as Job['hingePrices'],
    handlePrices: {},
    screwPrices: {} as Job['screwPrices'],
    connectingFittingPrices: {} as Job['connectingFittingPrices'],
    installRates: {} as Job['installRates'],
    units: [],
    ...overrides,
  };
}

describe('job order lock', () => {
  it('locks and unlocks a job', () => {
    const jobs = [stubJob()];
    const locked = setJobOrderLocked(jobs, 'j1', true);
    expect(isJobOrderLocked(locked[0])).toBe(true);
    expect(locked[0].orderLockedAt).toBeTruthy();

    const unlocked = setJobOrderLocked(locked, 'j1', false);
    expect(isJobOrderLocked(unlocked[0])).toBe(false);
    expect(unlocked[0].orderLockedAt).toBeUndefined();
  });

  it('duplicate clears lock', () => {
    const copy = duplicateJob(stubJob({ orderLocked: true, orderLockedAt: '2026-06-01T00:00:00.000Z' }));
    expect(copy.orderLocked).toBe(false);
    expect(copy.orderLockedAt).toBeUndefined();
  });
});