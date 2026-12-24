import AsyncStorage from '@react-native-async-storage/async-storage';
import pkceChallenge from 'react-native-pkce-challenge';
import PKCE from '../../src/common/helpers/pkce';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(async () => {}),
  removeItem: jest.fn(async () => {}),
}));
jest.mock('react-native-pkce-challenge', () => jest.fn());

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
    await expect(PKCE.getPKCE('a')).rejects.toThrow();
    expect(first.codeVerifier).toBe('v1');
    expect((await PKCE.getPKCE('b')).codeVerifier).toBe('v2');
  });

  it('does not restore a read that completes after clear', async () => {
    let finishRead;
    AsyncStorage.getItem.mockImplementationOnce(() => new Promise((resolve) => {
      finishRead = resolve;
    }));
    const reading = PKCE.getPKCE();
    await Promise.resolve();
    await PKCE.clearPKCE();
    finishRead(JSON.stringify({ codeChallenge: 'a', codeVerifier: 'v1' }));
    await expect(reading).rejects.toThrow();
    await expect(PKCE.getPKCE()).rejects.toThrow();
  });

  it('uses persisted existing data only for a cold code-only callback', async () => {
    AsyncStorage.getItem.mockResolvedValue(JSON.stringify({
      codeChallenge: 'a', codeVerifier: 'v1',
    }));
    expect((await PKCE.getPKCE()).codeVerifier).toBe('v1');
  });

  it('does not generate a replacement for missing or failed storage', async () => {
    await expect(PKCE.getPKCE()).rejects.toThrow();
    AsyncStorage.getItem.mockRejectedValueOnce(new Error('synthetic storage failure'));
    await expect(PKCE.getPKCE()).rejects.toThrow();
    expect(pkceChallenge).not.toHaveBeenCalled();
  });
});
