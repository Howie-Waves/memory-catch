import { describe, expect, it } from 'vitest';
import type { SecretVault } from '../util/keychain';
import { MacKeychain } from '../util/keychain';
import { createTestCore } from '../test/core-harness';

class FakeVault implements SecretVault {
  readonly secrets = new Map<string, string>();
  constructor(readonly available = true) {}
  get(name: string) {
    return this.secrets.get(name) ?? null;
  }
  set(name: string, value: string) {
    if (value === 'refused') throw new Error('locked');
    this.secrets.set(name, value);
  }
  delete(name: string) {
    this.secrets.delete(name);
  }
}

const endpoint = { format: 'anthropic' as const, baseUrl: 'https://llm.example/v1', apiKey: 'sk-secret-1234', model: 'm' };
const inDatabase = (core: ReturnType<typeof createTestCore>['core']) => JSON.stringify(core.repos.db.prepare('SELECT * FROM settings').all());

describe('where API keys are kept', () => {
  it('moves them to the keychain and back, and never shows them', async () => {
    const vault = new FakeVault();
    const { core } = createTestCore({ vault });
    core.settings.update({ llm: { chat: endpoint } });
    expect(inDatabase(core)).toContain('sk-secret-1234');

    const moved = core.settings.update({ security: { keyStorage: 'keychain' } });
    expect(moved.security).toEqual({ keyStorage: 'keychain', keychainAvailable: true });
    expect(JSON.stringify(moved)).not.toContain('sk-secret');
    expect(moved.llm.chat).toMatchObject({ hasKey: true, apiKeyHint: '…1234' });
    expect(inDatabase(core)).not.toContain('sk-secret');
    expect([...vault.secrets.values()]).toEqual(['sk-secret-1234']);
    expect(core.settings.chatEndpoint()!.apiKey).toBe('sk-secret-1234'); // still usable

    // a new key goes there too; other changes keep it
    core.settings.update({ llm: { chat: { ...endpoint, apiKey: 'sk-new-5678' } } });
    core.settings.update({ llm: { chat: { ...endpoint, apiKey: undefined, model: 'other' } } });
    expect(core.settings.chatEndpoint()).toMatchObject({ apiKey: 'sk-new-5678', model: 'other' });
    expect(inDatabase(core)).not.toContain('sk-new');

    core.settings.update({ security: { keyStorage: 'database' } });
    expect(vault.secrets.size).toBe(0);
    expect(core.settings.chatEndpoint()!.apiKey).toBe('sk-new-5678');

    core.settings.update({ llm: { chat: null } });
    expect(inDatabase(core)).not.toContain('sk-new');
    await core.close();
  });

  it('changes nothing when the keychain refuses or does not exist', async () => {
    const { core } = createTestCore({ vault: new FakeVault() });
    core.settings.update({ llm: { chat: { ...endpoint, apiKey: 'refused' } } });
    expect(() => core.settings.update({ security: { keyStorage: 'keychain' } })).toThrow('locked');
    expect(core.settings.keyStorage()).toBe('database');
    expect(core.settings.chatEndpoint()!.apiKey).toBe('refused');
    await core.close();

    const without = createTestCore();
    expect(without.core.settings.getPublic().security).toEqual({ keyStorage: 'database', keychainAvailable: false });
    expect(() => without.core.settings.update({ security: { keyStorage: 'keychain' } })).toThrow('钥匙串');
    await without.core.close();
  });

  it('knows that only macOS has this keychain', () => {
    const vault = new MacKeychain({ platform: 'linux' });
    expect(vault.available).toBe(false);
    expect(vault.get('x')).toBeNull();
  });
});
