import AsyncStorage from '@react-native-async-storage/async-storage';
import pkceChallenge from 'react-native-pkce-challenge';
import PKCE from '../../src/common/helpers/pkce';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(async () => {}),
  removeItem: jest.fn(async () => {}),
}));
jest.mock('react-native-pkce-challenge', () => jest.fn());

// Observe a rejection immediately, before awaiting any other asynchronous
// work. The returned promise always fulfills; assertions happen afterward.
const outcome = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error }),
  );

describe('PKCE attempt ownership', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    PKCE.generation = 0;
    PKCE.mutation = Promise.resolve();
    PKCE.pkce = null;
    PKCE.allowPersisted = true;
    AsyncStorage.getItem.mockResolvedValue(null);
    AsyncStorage.setItem.mockResolvedValue(undefined);
    AsyncStorage.removeItem.mockResolvedValue(undefined);
  });

  it('binds the verifier to the exact challenge and returns a snapshot', async () => {
    pkceChallenge.mockReturnValueOnce({ codeChallenge: 'a', codeVerifier: 'v1' });
    pkceChallenge.mockReturnValueOnce({ codeChallenge: 'b', codeVerifier: 'v2' });
    await PKCE.generatePKCE();
    const first = await PKCE.getPKCE('a');
    await PKCE.generatePKCE();
    expect((await outcome(PKCE.getPKCE('a'))).error).toBeInstanceOf(Error);
    expect(first.codeVerifier).toBe('v1');
    expect((await PKCE.getPKCE('b')).codeVerifier).toBe('v2');
  });

  it('does not restore a read that completes after clear', async () => {
    let finishRead;
    let signalReadStarted;
    const readStarted = new Promise((resolve) => {
      signalReadStarted = resolve;
    });
    AsyncStorage.getItem.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve;
          signalReadStarted();
        }),
    );

    const reading = outcome(PKCE.getPKCE());
    // Wait for the mock to enter the pending disk read, rather than assuming
    // the async implementation runs after exactly one microtask.
    expect(
      await Promise.race([
        readStarted.then(() => 'started'),
        reading.then(() => 'settled prematurely'),
      ]),
    ).toBe('started');
    await PKCE.clearPKCE();
    finishRead(JSON.stringify({ codeChallenge: 'a', codeVerifier: 'v1' }));
    expect((await reading).error).toBeInstanceOf(Error);
    expect(PKCE.pkce).toBeNull();
    expect((await outcome(PKCE.getPKCE())).error).toBeInstanceOf(Error);
  });

  it('uses persisted existing data only for a cold code-only callback', async () => {
    AsyncStorage.getItem.mockResolvedValue(JSON.stringify({
      codeChallenge: 'a', codeVerifier: 'v1',
    }));
    expect((await PKCE.getPKCE()).codeVerifier).toBe('v1');
  });

  it('does not generate a replacement for missing or failed storage', async () => {
    expect((await outcome(PKCE.getPKCE())).error).toBeInstanceOf(Error);
    AsyncStorage.getItem.mockRejectedValueOnce(new Error('synthetic storage failure'));
    expect((await outcome(PKCE.getPKCE())).error).toBeInstanceOf(Error);
    expect(pkceChallenge).not.toHaveBeenCalled();
  });
});
