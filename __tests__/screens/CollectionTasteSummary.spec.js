import React from 'react';
import { Alert } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { combineReducers, createStore } from 'redux';
import { Provider } from 'react-redux';
import { Button } from 'react-native-paper';
import CollectionStats from '../../src/screens/MyPage/MyCollection/CollectionStats';
import en from '../../src/common/constants/strings/en.json';
import bookmarkLibrary from '../../src/common/reducers/bookmarkLibrary';
import classifications from '../../src/common/reducers/classifications';

const mockI18n = new Proxy(
  { formatString: (...parts) => parts.join(' ') },
  { get: (target, key) => target[key] || String(key) },
);
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: mockI18n }),
  connectLocalization: (Comp) => Comp,
}));
jest.mock('../../src/components/BottomInset', () => () => null);
jest.mock('../../src/components/CollectionExportSection', () => () => null);

afterEach(() => jest.restoreAllMocks());

test('says why the taste summary failed for a saved http address', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const store = createStore(
    combineReducers({
      bookmarkLibrary,
      classifications,
      aiSettings: (state = {}) => state,
    }),
    {
      bookmarkLibrary: {
        ...bookmarkLibrary(undefined, { type: '@@INIT' }),
        items: { 'illust:1': { id: 1, type: 'illust', title: 'A', tags: ['a'] } },
      },
      aiSettings: { baseUrl: 'http://192.168.1.5:8080', apiKey: 'k', model: 'm' },
    },
  );
  let tree;
  await act(async () => {
    tree = renderer.create(
      <Provider store={store}>
        <CollectionStats />
      </Provider>,
    );
  });
  const button = tree.root
    .findAllByType(Button)
    .find(({ props }) => props.children === 'collectionTasteGenerate');
  await act(async () => button.props.onPress());

  expect(alert).toHaveBeenCalledWith(
    'aiSettingsTitle',
    expect.stringContaining(en.aiSettingsHttpsRequired),
  );
  await act(async () => tree.unmount());
});
