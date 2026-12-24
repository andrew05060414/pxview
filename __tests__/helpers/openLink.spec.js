import { Linking } from 'react-native';
import openLink from '../../src/common/helpers/openLink';

describe('openLink', () => {
  afterEach(() => jest.restoreAllMocks());

  test('opens a site that Android 11+ hides from canOpenURL', async () => {
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await openLink('https://example.com');
    expect(openURL).toHaveBeenCalledWith('https://example.com');
  });

  test('ignores a link that no app can open', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no activity'));
    await expect(openLink('foo://bar')).resolves.toBeUndefined();
  });
});
