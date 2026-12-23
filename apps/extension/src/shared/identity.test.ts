import { expect, it } from 'vitest';
import { createIdentity } from './identity';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';

function storageWith(data: Record<string, unknown>): chrome.storage.StorageArea {
  return {
    get: async (key: string) => ({ [key]: data[key] }),
    set: async (patch: Record<string, unknown>) => void Object.assign(data, patch),
  } as unknown as chrome.storage.StorageArea;
}

it('makes up one secret, also when asked twice at once, and keeps it after a restart', async () => {
  const data: Record<string, unknown> = {};
  const identity = createIdentity({ storage: storageWith(data), extensionId: EXTENSION_ID });
  const [first, second] = await Promise.all([identity(), identity()]);
  expect(second).toEqual(first);
  expect(first['x-memory-catch-extension']).toMatch(new RegExp(`^${EXTENSION_ID}\\.[\\w-]{32,200}$`));
  expect(await createIdentity({ storage: storageWith(data), extensionId: EXTENSION_ID })()).toEqual(first);
});
