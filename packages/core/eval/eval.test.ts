import { describe, expect, it } from 'vitest';
import { createTestCore } from '../src/test/core-harness';
import { evaluate, loadEvalLibrary } from './evaluate';
import { HELD_OUT, QUERIES } from './corpus';

/**
 * A guard, not the measurement: it runs without the real embedding model (words only), so it catches changes that
 * break keyword search, the reading of questions, or ranking. `pnpm eval:search` measures with the real model.
 */
describe('search quality (without the real model)', () => {
  it('stays at least as good as it was', async () => {
    const { core, clock } = createTestCore();
    const keys = await loadEvalLibrary(core, clock);
    const tuned = await evaluate(core, keys, QUERIES);
    const heldOut = await evaluate(core, keys, HELD_OUT);
    await core.close();
    const by = (group: string) => {
      const list = tuned.outcomes.filter((o) => o.query.group === group);
      return list.filter((o) => o.rank === 1).length / list.length;
    };
    // what depends on words, time, type, site and the browser history does not need the model
    expect(by('words')).toBe(1);
    expect(by('time')).toBeGreaterThanOrEqual(0.85);
    expect(by('type+site')).toBeGreaterThanOrEqual(0.85);
    expect(by('history')).toBe(1);
    expect(tuned.mrr).toBeGreaterThanOrEqual(0.72);
    expect(heldOut.mrr).toBeGreaterThanOrEqual(0.46);
  });
});
