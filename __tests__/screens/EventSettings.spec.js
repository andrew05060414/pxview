import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  Button,
  NativeModules,
  Switch,
  Text,
  TextInput,
} from 'react-native';
import en from '../../src/common/constants/strings/en.json';
import { reporter } from '../../src/common/helpers/pxviewEvents';
import EventSettings from '../../src/screens/MyPage/EventSettings';

jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({
    i18n: {
      ...require('../../src/common/constants/strings/en.json'),
      eventDeliveryFailed: 'NOT DELIVERED',
    },
  }),
}));

afterEach(() => {
  delete NativeModules.PXEventTransport;
  jest.restoreAllMocks();
});

test.each([
  ['tells', true],
  ['does not tell', false],
])('%s that events were dropped when failed is %s', (_name, failed) => {
  const saved = { enabled: true, endpoint: '', queue: [], failed };
  jest.spyOn(reporter, 'snapshot').mockReturnValue(saved);
  let tree;
  act(() => {
    tree = renderer.create(<EventSettings />);
  });
  expect(JSON.stringify(tree.toJSON()).includes('NOT DELIVERED')).toBe(failed);
  act(() => tree.unmount());
});

test('says what to do about a saved http address of a public host', async () => {
  const post = jest.fn().mockResolvedValue(200);
  NativeModules.PXEventTransport = { post, cancel: jest.fn() };
  const events = { addEventListener: () => {} };
  const saved = {
    enabled: true,
    endpoint: 'http://pxread.example',
    hasToken: true,
    queue: [{ event: { item_id: 1 }, attempts: 0, due: 0 }],
  };
  reporter.start(
    { getItem: async () => JSON.stringify(saved), setItem: async () => {} },
    { read: async () => 'token', write: async () => {} },
    events,
    events,
  );
  let tree;
  await act(async () => {
    tree = renderer.create(<EventSettings />);
  });
  const hasText = (text) =>
    tree.root.findAllByType(Text).some(({ props }) => props.children === text);
  const button = (title) =>
    tree.root.findAllByType(Button).find(({ props }) => props.title === title);
  const enter = (label, value) =>
    act(() =>
      tree.root
        .findAllByType(TextInput)
        .find(({ props }) => props.accessibilityLabel === label)
        .props.onChangeText(value),
    );
  const save = () => act(async () => button('保存配置').props.onPress());

  expect(hasText(en.eventAddressHeld)).toBe(true);
  expect(button('立即重试').props.disabled).toBe(true);

  await save();
  expect(hasText(en.backendUrlNotAllowed)).toBe(true);

  enter('后端地址', 'http://192.168.1.5:18000');
  await save();
  expect(hasText(en.eventTokenNeeded)).toBe(true);
  expect(hasText(en.eventAddressHeld)).toBe(true);
  expect(post).not.toHaveBeenCalled();

  enter('Bearer Token', 'local token');
  await save();
  expect(hasText(en.eventAddressHeld)).toBe(false);
  expect(tree.root.findByType(Switch).props.value).toBe(true);
  expect(reporter.snapshot().queue).toEqual([]);
  expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ['http://192.168.1.5:18000/api/events/pxview', 'local token'],
  ]);
  act(() => tree.unmount());
});
