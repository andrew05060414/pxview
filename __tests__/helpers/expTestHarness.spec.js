import zlib from 'zlib';
import DeviceInfo from 'react-native-device-info';
import pixiv from '../../src/common/helpers/apiClient';
import {
  MOCK_PNG,
  setupExpMockEnvironment,
} from '../../src/common/helpers/expTestHarness';

describe('expTestHarness', () => {
  it('replaces only Pixiv calls that the app really makes', () => {
    DeviceInfo.getBundleId = () => 'com.utopia.pxviewr.exp';
    setupExpMockEnvironment(null, 'home');

    const replaced = Object.keys(pixiv).filter(
      (key) => typeof pixiv[key] === 'function',
    );
    expect(replaced).toEqual(
      expect.arrayContaining(['illustRecommended', 'illustRanking']),
    );
    replaced.forEach((name) => {
      expect([name, typeof Object.getPrototypeOf(pixiv)[name]]).toEqual([
        name,
        'function',
      ]);
    });
  });

  it('uses a test picture that can be decoded', () => {
    const png = Buffer.from(MOCK_PNG.split(',')[1], 'base64');
    const at = png.indexOf('IDAT');
    const data = png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4));

    expect(() => zlib.inflateSync(data)).not.toThrow();
  });
});
