import React from 'react';
import { Alert } from 'react-native';
import { Provider } from 'react-redux';
import renderer, { act } from 'react-test-renderer';
import { combineReducers, createStore } from 'redux';
import { Button, TextInput } from 'react-native-paper';
import RNFetchBlob from 'react-native-blob-util';
import { setAiSettings } from '../../src/common/actions/aiSettings';
import aiSettings from '../../src/common/reducers/aiSettings';
import en from '../../src/common/constants/strings/en.json';
import AISettings from '../../src/screens/MyPage/AISettings';

jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    (
      <Component
        {...props}
        i18n={require('../../src/common/constants/strings/en.json')}
      />
    ),
}));

const HTTP = 'http://llm.test';
const LOCAL = 'http://192.168.1.2:11434';
const HTTPS = 'https://llm.test';

describe('address in the AI settings', () => {
  let store;
  let tree;

  const open = (baseUrl) => {
    store = createStore(combineReducers({ aiSettings }));
    store.dispatch(setAiSettings({ baseUrl, apiKey: 'key' }));
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <AISettings />
        </Provider>,
      );
    });
  };
  const enter = (value) =>
    act(() =>
      tree.root
        .findAllByType(TextInput)
        .find(({ props }) => props.label === en.aiSettingsBaseUrl)
        .props.onChangeText(value),
    );
  const press = (label) =>
    act(async () =>
      tree.root
        .findAllByType(Button)
        .find(({ props }) => props.children === label)
        .props.onPress(),
    );

  beforeEach(() => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    RNFetchBlob.fetch.mockReset();
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.restoreAllMocks();
  });

  it.each([HTTP, 'llm.test'])('is not saved if it is %s', async (address) => {
    open(HTTPS);
    enter(address);
    await press(en.save);
    expect(Alert.alert.mock.calls).toEqual([
      [en.aiSettingsTitle, en.backendUrlNotAllowed],
    ]);
    expect(store.getState().aiSettings.baseUrl).toBe(HTTPS);

    // It can still be corrected or removed.
    for (const allowed of [` ${HTTPS}/v1 `, LOCAL, '']) {
      enter(allowed);
      await press(en.save);
      expect(store.getState().aiSettings.baseUrl).toBe(allowed.trim());
    }
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  });

  it('is not tested if it was saved with http for a public host', async () => {
    open(HTTP);
    await press(en.aiSettingsTestConnection);
    expect(Alert.alert.mock.calls).toEqual([
      [
        en.aiSettingsTitle,
        `${en.aiSettingsTestFailure}\n${en.backendUrlNotAllowed}`,
      ],
    ]);
    expect(RNFetchBlob.fetch).not.toHaveBeenCalled();
  });
});
