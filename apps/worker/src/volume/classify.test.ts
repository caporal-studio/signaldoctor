import { describe, it, expect } from 'vitest';
import { classifyVolumeDrop, updateBaseline } from './classify.js';

const cfg = { minSamples: 2, dropThreshold: 0.4 };
const base = { eventName: 'add_to_cart', dow: 6, hour: 14, hourStart: '2026-07-11T14:00:00.000Z', cfg };

describe('classifyVolumeDrop', () => {
  it('fires when active and count is far below expected', () => {
    const r = classifyVolumeDrop({ ...base, count: 200, avgCount: 5000, sampleCount: 10 });
    expect(r?.checkName).toBe('volume_drop');
    expect(r?.evidence.expected).toBe(5000);
    expect(r?.evidence.count).toBe(200);
  });
  it('does NOT fire while still learning (sampleCount < minSamples)', () => {
    expect(classifyVolumeDrop({ ...base, count: 0, avgCount: 5000, sampleCount: 1 })).toBeNull();
  });
  it('does NOT fire when count is within threshold', () => {
    // 2500 >= 5000 * 0.4 (=2000) → not a drop
    expect(classifyVolumeDrop({ ...base, count: 2500, avgCount: 5000, sampleCount: 10 })).toBeNull();
  });
  it('does NOT fire when baseline avg is 0 (no expectation yet)', () => {
    expect(classifyVolumeDrop({ ...base, count: 0, avgCount: 0, sampleCount: 5 })).toBeNull();
  });
});

describe('updateBaseline', () => {
  it('incremental mean: first sample sets the average', () => {
    expect(updateBaseline(0, 0, 100)).toEqual({ avgCount: 100, sampleCount: 1 });
  });
  it('incremental mean: second sample averages', () => {
    expect(updateBaseline(100, 1, 200)).toEqual({ avgCount: 150, sampleCount: 2 });
  });
});
