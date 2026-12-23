import { describe, expect, it } from 'vitest';
import { createTestContext } from '../test/harness';
import { PairingService } from './pairing.service';

const OURS = 'abcdefghijklmnopabcdefghijklmnop';
const OTHER = 'ponmlkjihgfedcbaponmlkjihgfedcba';
const CHROME = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const EDGE = `${CHROME} Edg/140.0.0.0`;
const token = (id: string, secret = 'secret-secret-secret') => `${id}.${secret}`;

function setup() {
  const t = createTestContext();
  const pairing = new PairingService(t.ctx);
  const states = () => pairing.status().extensions.map((e) => [e.id.split('.')[0], e.state]);
  return { ...t, pairing, states };
}

describe('which browser extensions may talk to the service', () => {
  it('accepts the first one that introduces itself and keeps others waiting', () => {
    const { pairing, events, states } = setup();
    expect(pairing.allows({ originId: OURS, token: token(OURS), userAgent: CHROME })).toBe(true);
    expect(pairing.allows({ originId: OURS, token: token(OURS), userAgent: CHROME })).toBe(true);
    expect(pairing.allows({ originId: OTHER, token: token(OTHER) })).toBe(false);
    expect(states()).toEqual([[OTHER, 'waiting'], [OURS, 'allowed']]);
    expect(pairing.status().extensions[1]).toMatchObject({ browser: 'Chrome', outdated: false });
    expect(pairing.allowedIds()).toEqual([OURS]);
    expect(events.filter((e) => e.type === 'extensions.changed')).toHaveLength(2); // one connected, one is asking
  });

  it('lets the user decide, and a no stays a no', () => {
    const { pairing, states } = setup();
    pairing.allows({ originId: OURS, token: token(OURS) });
    pairing.allows({ originId: OTHER, token: token(OTHER) });
    const other = pairing.status().extensions[0]!.id;
    pairing.answer(other, false);
    expect(pairing.allows({ originId: OTHER, token: token(OTHER) })).toBe(false);
    expect(states()).toEqual([[OURS, 'allowed'], [OTHER, 'blocked']]); // not asking again
    pairing.answer(other, true);
    expect(pairing.allows({ originId: OTHER, token: token(OTHER) })).toBe(true);
    // disconnecting the only one that is left does not let it back in by itself
    pairing.answer(pairing.status().extensions.find((e) => e.id.startsWith(OURS))!.id, false);
    expect(pairing.allows({ originId: OURS, token: token(OURS) })).toBe(false);
    expect(() => pairing.answer('unknown', true)).toThrow();
  });

  it('can forget one, so that it asks again', () => {
    const { pairing, states } = setup();
    pairing.allows({ originId: OURS, token: token(OURS) });
    pairing.allows({ originId: OTHER, token: token(OTHER) });
    pairing.answer(pairing.status().extensions[0]!.id, false);
    pairing.remove(pairing.status().extensions[1]!.id);
    expect(states()).toEqual([[OURS, 'allowed']]);
    pairing.allows({ originId: OTHER, token: token(OTHER) });
    expect(states()).toEqual([[OTHER, 'waiting'], [OURS, 'allowed']]);
  });

  it('tells the same extension in two browsers apart', () => {
    const { pairing } = setup();
    pairing.allows({ originId: OURS, token: token(OURS, 'chrome-chrome-chrome'), userAgent: CHROME });
    expect(pairing.allows({ originId: OURS, token: token(OURS, 'edge-edge-edge-edge'), userAgent: EDGE })).toBe(false);
    pairing.answer(pairing.status().extensions.find((e) => e.browser === 'Microsoft Edge')!.id, true);
    expect(pairing.allows({ originId: OURS, token: token(OURS, 'edge-edge-edge-edge') })).toBe(true);
    expect(pairing.allows({ originId: OURS, token: token(OURS, 'chrome-chrome-chrome') })).toBe(true);
    expect(pairing.allowedIds()).toEqual([OURS]);
  });

  it('is not fooled by a borrowed name or a wrong secret', () => {
    const { pairing } = setup();
    pairing.allows({ originId: OURS, token: token(OURS) });
    expect(pairing.allows({ originId: OTHER, token: token(OURS) })).toBe(false); // says it is ours, the browser says otherwise
    expect(pairing.allows({ originId: null, token: token(OURS, 'wrong-wrong-wrong-wrong') })).toBe(false);
    expect(pairing.allows({ originId: null, token: token(OURS) })).toBe(true); // a request without an Origin header
  });

  it('works with extensions from before 0.2 until one that introduces itself has connected', () => {
    const { pairing } = setup();
    expect(pairing.allows({ originId: OURS, token: null })).toBe(true);
    expect(pairing.lastSeenAt()).not.toBeNull();
    expect(pairing.allows({ originId: OURS, token: token(OURS) })).toBe(true);
    expect(pairing.allows({ originId: OURS, token: null })).toBe(false);
    const old = pairing.status().extensions.find((e) => e.state === 'waiting')!;
    expect(old.outdated).toBe(true);
    expect(() => pairing.answer(old.id, true)).toThrow('更新');
  });

  it('keeps only a fingerprint of the secret', () => {
    const { pairing, repos, clock, states } = setup();
    pairing.allows({ originId: OURS, token: token(OURS) });
    expect(JSON.stringify(repos.db.prepare('SELECT * FROM extensions').all())).not.toContain('secret-secret');
    clock.advance(25 * 3_600_000);
    pairing.allows({ originId: OTHER, token: token(OTHER) });
    clock.advance(25 * 3_600_000);
    expect(states()).toEqual([[OURS, 'allowed']]); // asked long ago, gone since
  });
});
