import React from 'react';
import { Alert } from 'react-native';
import { Provider } from 'react-redux';
import renderer, { act } from 'react-test-renderer';
import { Button } from 'react-native-paper';
import { combineReducers, createStore } from 'redux';
import { setAiSettings } from '../../src/common/actions/aiSettings';
import aiSettings from '../../src/common/reducers/aiSettings';
import classifications from '../../src/common/reducers/classifications';
import en from '../../src/common/constants/strings/en.json';
import CollectionStats from '../../src/screens/MyPage/MyCollection/CollectionStats';

jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({
    i18n: {
      ...require('../../src/common/constants/strings/en.json'),
      formatString: (text) => text,
    },
  }),
}));
jest.mock('../../src/components/CollectionExportSection', () => () => null);
jest.mock(
  '../../src/screens/MyPage/MyCollection/CollectionSearchSection',
  () => () => null,
);
jest.mock(
  '../../src/screens/MyPage/MyCollection/CollectionGroupingSection',
  () => () => null,
);
jest.mock(
  '../../src/screens/MyPage/MyCollection/CollectionRulesSection',
  () => () => null,
);

const bookmarkLibrary = {
  syncing: false,
  progress: { pagesDone: 0, itemsSynced: 0 },
  items: {
    'illust:1': {
      id: '1',
      type: 'illust',
      title: 'Work',
      tags: ['art'],
      userId: '2',
      userName: 'Artist',
    },
  },
};

test('says why the taste summary failed', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const store = createStore(
    combineReducers({
      aiSettings,
      bookmarkLibrary: (state = bookmarkLibrary) => state,
      classifications,
    }),
  );
  store.dispatch(setAiSettings({ baseUrl: 'http://llm.test', apiKey: 'key' }));
  let tree;
  act(() => {
    tree = renderer.create(
      <Provider store={store}>
        <CollectionStats />
      </Provider>,
    );
  });
  await act(async () =>
    tree.root
      .findAllByType(Button)
      .find(({ props }) => props.children === en.collectionTasteGenerate)
      .props.onPress(),
  );
  expect(Alert.alert.mock.calls).toEqual([
    [
      en.aiSettingsTitle,
      `${en.aiSettingsTestFailure}\n${en.aiSettingsHttpsRequired}`,
    ],
  ]);
  act(() => tree.unmount());
});
