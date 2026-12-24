import zlib from 'zlib';
import { combineReducers, createStore } from 'redux';
import DeviceInfo from 'react-native-device-info';
import BootSplash from 'react-native-bootsplash';
import RNFetchBlob from 'react-native-blob-util';
import pixiv from '../../src/common/helpers/apiClient';
import { AUTH_LOGOUT } from '../../src/common/constants/actionTypes';
import {
  MOCK_PNG,
  reportShownScreen,
  setupExpMockEnvironment,
} from '../../src/common/helpers/expTestHarness';

jest.mock('react-native-bootsplash', () => ({
  hide: jest.fn(() => Promise.resolve()),
}));

describe('expTestHarness', () => {
  describe('reportShownScreen', () => {
    const state = {
      index: 1,
      routes: [
        { name: 'Main' },
        { name: 'Settings', state: { routes: [{ name: 'Inner' }] } },
      ],
    };

    beforeEach(() => {
      BootSplash.hide.mockClear();
      RNFetchBlob.fs.writeFile.mockClear();
    });

    it('does nothing in the real app', async () => {
      DeviceInfo.getBundleId = () => 'com.utopia.pxviewr';
      await reportShownScreen(state);

      expect(BootSplash.hide).not.toHaveBeenCalled();
      expect(RNFetchBlob.fs.writeFile).not.toHaveBeenCalled();
    });

    it('writes the route once the splash screen is gone', async () => {
      DeviceInfo.getBundleId = () => 'com.utopia.pxviewr.exp';
      let hideSplash;
      BootSplash.hide.mockReturnValueOnce(
        new Promise((resolve) => {
          hideSplash = resolve;
        }),
      );
      const report = reportShownScreen(state);
      await Promise.resolve();
      expect(RNFetchBlob.fs.writeFile).not.toHaveBeenCalled();

      hideSplash();
      await report;
      expect(RNFetchBlob.fs.writeFile).toHaveBeenCalledWith(
        expect.stringMatching(/\/exp-shown-screen\.txt$/),
        'Settings/Inner',
        'utf8',
      );
    });
  });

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

  it('keeps the mock user when the saved state has none', () => {
    // It is set up once for each start of the app.
    jest.isolateModules(() => {
      require('react-native-device-info').default.getBundleId = () =>
        'com.utopia.pxviewr.exp';
      const harness = require('../../src/common/helpers/expTestHarness');
      const auth = require('../../src/common/reducers/auth').default;
      const { REHYDRATE } = require('redux-persist');
      const store = createStore(
        combineReducers({
          auth,
          _persist: (state = { rehydrated: false }, { type }) =>
            type === REHYDRATE ? { rehydrated: true } : state,
        }),
      );
      harness.setupExpMockEnvironment(store, 'my_page');
      store.dispatch({
        type: REHYDRATE,
        payload: { auth: { user: null } },
      });
      expect(store.getState().auth.user).toBe(harness.mockUser);
      store.dispatch({ type: AUTH_LOGOUT.SUCCESS });
      expect(store.getState().auth.user).toBeNull();
    });
  });

  it('uses a test picture that can be decoded', () => {
    const png = Buffer.from(MOCK_PNG.split(',')[1], 'base64');
    const at = png.indexOf('IDAT');
    const data = png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4));

    expect(() => zlib.inflateSync(data)).not.toThrow();
  });
});
