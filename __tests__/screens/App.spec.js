import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, Dimensions } from 'react-native';
import App from '../../src/screens/App/App';
import { THEME_TYPES } from '../../src/common/constants';

const mockState = {
  auth: { rehydrated: true, user: { id: 1 } },
  initialScreenSettings: { routeName: 'Recommended' },
  theme: { name: 'LIGHT' },
};
const mockNavigatorRender = jest.fn();
const mockThemes = [];

jest.mock('react-redux', () => ({
  useSelector: (selector) => selector(mockState),
}));
jest.mock('react-native-bootsplash', () => ({ hide: async () => {} }));
jest.mock('react-native-flash-message', () => () => null);
jest.mock('../../src/common/helpers/firebase', () => ({
  disableFirebaseCollectionIfUnconfigured: () => {},
  logScreenView: () => {},
}));
jest.mock('../../src/navigations/AuthNavigator', () => () => null);
jest.mock('../../src/containers/ModalRoot', () => () => null);
jest.mock('../../src/components/PXSnackbar', () => () => null);
jest.mock('../../src/components/Loader', () => () => null);
jest.mock('../../src/navigations/AppNavigator', () => {
  const ReactLib = require('react');
  // like a screen: only a changed theme renders it again
  const Screen = ReactLib.memo(() => {
    mockThemes.push(require('react-native-paper').useTheme());
    require('@react-navigation/native').useTheme();
    return null;
  });
  return () => {
    mockNavigatorRender();
    return ReactLib.createElement(Screen);
  };
});

describe('App', () => {
  let onResize;
  let onAppState;
  let tree;

  beforeEach(async () => {
    mockThemes.length = 0;
    mockNavigatorRender.mockClear();
    mockState.theme = { name: THEME_TYPES.LIGHT };
    const remove = () => {};
    jest.spyOn(Dimensions, 'addEventListener').mockImplementation((_, fn) => {
      onResize = fn;
      return { remove };
    });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
      onAppState = fn;
      return { remove };
    });
    await act(async () => {
      tree = renderer.create(<App />);
    });
  });

  afterEach(async () => {
    await act(async () => tree.unmount());
    jest.restoreAllMocks();
  });

  test.each([
    ['folding', () => onResize({ window: { width: 400, height: 800 } })],
    ['returning to the app', () => onAppState('active')],
  ])('%s renders the app, but not what only reads the theme', async (_, run) => {
    const renders = mockNavigatorRender.mock.calls.length;
    const screens = mockThemes.length;
    await act(async () => run());
    expect(mockNavigatorRender.mock.calls.length).toBeGreaterThan(renders);
    expect(mockThemes).toHaveLength(screens);
  });

  test('a changed theme reaches the screens', async () => {
    const light = mockThemes[mockThemes.length - 1];
    mockState.theme = { name: THEME_TYPES.DARK };
    await act(async () => onAppState('active'));
    const dark = mockThemes[mockThemes.length - 1];
    expect(light.dark).toBe(false);
    expect(dark.dark).toBe(true);
    expect(dark.colors.headerBackground).toBe('#1a1a1a');
  });
});
