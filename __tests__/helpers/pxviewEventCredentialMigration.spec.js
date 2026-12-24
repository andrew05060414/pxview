import { createReporter } from '../../src/common/helpers/pxviewEvents';
import { eventCredentials } from '../../src/common/helpers/eventCredentials';

// Model a person accepting each separately displayed prompt, not an internal bypass.
async function configureConfirmed(r, enabled, url, secret, choice = 'send') {
  let decision;
  for (let step = 0; step < 3; step += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await r.configure(enabled, url, secret, decision);
    } catch (e) {
      if (!e.preview) throw e;
      if (e.message === 'queue') decision = { preview: e.preview, choice };
      else if (e.message === 'confirmHttp')
        decision = { preview: e.preview, allowHttp: true };
      else throw e;
    }
  }
  throw new Error('Unexpected confirmation loop');
}

const oldUrl = 'http://reader.test';
const newUrl = 'https://reader.test';
const primary = 'pxview.events.token';
const alternate = primary + '.alternate';
const queued = [
  { event: { type: 'private-fixture', item_id: 1 }, attempts: 1, due: 7 },
];

function fixture(initialUrl = oldUrl, legacyUnavailable = false) {
  const slots = new Map([
    [primary, { username: initialUrl, password: 'fixture-old' }],
  ]);
  let raw = JSON.stringify({
    enabled: true,
    endpoint: initialUrl,
    hasToken: true,
    ...(legacyUnavailable ? { tokenUnavailable: true } : {}),
    queue: queued,
  });
  let failCommit = false;
  let failStage = false;
  let failRetire = false;
  let locked = false;
  const keychain = {
    async getGenericPassword({ service }) {
      if (locked) throw Error('Keychain temporarily locked');
      return slots.get(service) || false;
    },
    async setGenericPassword(username, password, { service }) {
      if (failStage) return false;
      slots.set(service, { username, password });
      return { service };
    },
    async resetGenericPassword({ service }) {
      if (failRetire) throw Error('cleanup unavailable');
      slots.delete(service);
      return true;
    },
  };
  const vault = eventCredentials(keychain);
  async function boot(onSet) {
    const reporter = createReporter();
    const ready = new Promise((resolve) => {
      const off = reporter.subscribe(() => {
        off();
        resolve();
      });
    });
    reporter.start(
      {
        getItem: async () => raw,
        async setItem(_, text) {
          if (failCommit) throw Error('write unavailable');
          raw = text;
          onSet?.();
        },
      },
      vault,
      { addEventListener: (f) => f({ isConnected: false }) },
      { addEventListener() {} },
    );
    await ready;
    return reporter;
  }
  return {
    slots,
    boot,
    vault,
    durable: () => JSON.parse(raw),
    lock: (v) => {
      locked = v;
    },
    stageFails: (v) => {
      failStage = v;
    },
    commitFails: (v) => {
      failCommit = v;
    },
    retireFails: (v) => {
      failRetire = v;
    },
  };
}

it('preserves the legacy credential, queued events and authority across a failed commit and restart', async () => {
  const f = fixture();
  const reporter = await f.boot();
  f.commitFails(true);
  await expect(configureConfirmed(reporter, true, newUrl, 'fixture-new')).rejects.toThrow(
    'write unavailable',
  );
  expect(f.durable().endpoint).toBe(oldUrl);
  expect(f.durable().queue).toEqual(queued);
  expect(f.slots.get(primary).password).toBe('fixture-old');
  expect(f.slots.get(alternate).password).toBe('fixture-new');

  const restarted = await f.boot();
  expect(restarted.snapshot().enabled).toBe(true);
  expect(restarted.snapshot().tokenUnavailable).toBeUndefined();
  f.commitFails(false);
  // A scheme change cannot implicitly reuse either the old token or the staged copy.
  await expect(restarted.configure(true, newUrl)).rejects.toThrow('Token');
  await configureConfirmed(restarted, true, newUrl, 'fixture-reentered');
  expect(f.slots.get(alternate)).toEqual({
    username: newUrl,
    password: 'fixture-reentered',
  });
  expect(f.durable().credentialSlot).toBe(1);
  expect(f.durable().queue.map((row) => row.event)).toEqual(
    queued.map((row) => row.event),
  );
  expect(JSON.stringify(f.durable())).not.toContain('fixture-old');
  expect(JSON.stringify(f.durable())).not.toContain('fixture-new');
});

it('leaves the old state intact when keychain staging itself fails', async () => {
  const f = fixture();
  const reporter = await f.boot();
  f.stageFails(true);
  await expect(configureConfirmed(reporter, true, newUrl, 'fixture-new')).rejects.toThrow(
    'Cannot store',
  );
  expect(f.durable().endpoint).toBe(oldUrl);
  expect(f.slots.size).toBe(1);
  expect((await f.boot()).snapshot().enabled).toBe(true);
});

it('uses only the committed slot after cleanup failure or a crash before cleanup', async () => {
  const f = fixture();
  const reporter = await f.boot();
  f.retireFails(true);
  await configureConfirmed(reporter, true, newUrl, 'fixture-new');
  expect(f.slots.size).toBe(2);
  const restarted = await f.boot();
  expect(restarted.snapshot().enabled).toBe(true);
  expect(await f.vault.read(newUrl, f.durable().credentialSlot)).toBe(
    'fixture-new',
  );
  await expect(f.vault.read(newUrl, 0)).rejects.toThrow();
  await expect(f.vault.read('https://other.test', 1)).rejects.toThrow();
  await expect(f.vault.read(newUrl, 2)).rejects.toThrow();
  // If the selected service is missing, never use any stale one.
  f.slots.delete(alternate);
  expect((await f.boot()).snapshot().tokenUnavailable).toBe(true);
});

it('rotates same-endpoint credentials without changing the committed token on write failure', async () => {
  const f = fixture();
  let reporter = await f.boot();
  await configureConfirmed(reporter, true, newUrl, 'fixture-new');
  f.commitFails(true);
  await expect(
    reporter.configure(true, newUrl, 'fixture-other'),
  ).rejects.toThrow('write unavailable');
  reporter = await f.boot();
  expect(await f.vault.read(newUrl, reporter.snapshot().credentialSlot)).toBe(
    'fixture-new',
  );
  f.commitFails(false);
  await reporter.configure(true, newUrl, 'fixture-other');
  expect(f.durable().credentialSlot).toBe(0);
  expect(await f.vault.read(newUrl, 0)).toBe('fixture-other');
  await reporter.configure(true, newUrl, '');
  expect(f.slots.size).toBe(0);
  expect(f.durable().hasToken).toBe(false);
  expect(f.durable().queue).toHaveLength(1);
});

it('can disable while Keychain is locked, then unlock, restart and re-enable without re-entry', async () => {
  const f = fixture(newUrl);
  f.lock(true);
  let reporter = await f.boot();
  expect(reporter.snapshot()).toMatchObject({
    enabled: false,
    tokenUnavailable: true,
    hasToken: true,
    queue: queued,
  });
  await reporter.configure(false, newUrl);
  expect(reporter.snapshot().tokenUnavailable).toBe(true);
  expect(f.durable()).toMatchObject({
    enabled: false,
    endpoint: newUrl,
    hasToken: true,
    queue: queued,
  });
  expect(f.durable()).not.toHaveProperty('tokenUnavailable');
  expect(f.slots.get(primary).password).toBe('fixture-old');

  f.lock(false);
  reporter = await f.boot();
  expect(reporter.snapshot().enabled).toBe(false);
  expect(reporter.snapshot().tokenUnavailable).toBeUndefined();
  await reporter.configure(true, newUrl);
  expect(f.durable()).toMatchObject({
    enabled: true,
    endpoint: newUrl,
    hasToken: true,
    queue: queued,
  });
  expect(f.slots.size).toBe(1);
  expect(await f.vault.read(newUrl, f.durable().credentialSlot)).toBe('fixture-old');
});

it('clears a stale persisted read error when authoritative Keychain read succeeds', async () => {
  const f = fixture(newUrl, true);
  const reporter = await f.boot();
  expect(reporter.snapshot().tokenUnavailable).toBeUndefined();
  await reporter.configure(true, newUrl);
  expect(f.durable()).not.toHaveProperty('tokenUnavailable');
  expect(await f.vault.read(newUrl, f.durable().credentialSlot)).toBe('fixture-old');
});
