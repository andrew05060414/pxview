import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  Alert,
  NativeModules,
  Text,
  TextInput,
} from 'react-native';
import { Button } from 'react-native-paper';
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

test('says that events could not be delivered yet, and can drop them', async () => {
  const post = jest.fn().mockRejectedValue(new Error('no answer'));
  NativeModules.PXEventTransport = { post, cancel: jest.fn() };
  const events = { addEventListener: () => {} };
  const saved = {
    enabled: true,
    endpoint: 'http://192.168.1.5:18000',
    httpConsentOrigin: 'http://192.168.1.5:18000',
    hasToken: false,
    queue: [{ event: { item_id: 1 }, attempts: 0, due: 0 }],
  };
  reporter.start(
    { getItem: async () => JSON.stringify(saved), setItem: async () => {} },
    { read: async () => '', write: async () => {} },
    events,
    events,
  );
  let tree;
  await act(async () => {
    tree = renderer.create(<EventSettings />);
  });
  const shown = () => JSON.stringify(tree.toJSON());
  expect(shown()).toContain(en.eventNotDeliveredYet);

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  act(() =>
    tree.root
      .findAllByType(TextInput)
      .find(({ props }) => props.accessibilityLabel === '后端地址')
      .props.onChangeText('http://192.168.1.6:18000'),
  );
  await act(async () =>
    tree.root
      .findAllByType(Button)
      .find(({ props }) => props.children === '保存配置')
      .props.onPress(),
  );
  const [, , buttons] = alert.mock.calls[0];
  await act(async () =>
    buttons.find(({ text }) => text === en.eventQueueDiscard).onPress(),
  );
  const [title, warning, httpButtons] = alert.mock.calls[1];
  expect(title).toBe(en.eventHttpTitle);
  expect(warning).toContain('http://192.168.1.6:18000');
  expect(reporter.snapshot().queue).toHaveLength(1);
  await act(async () => httpButtons.find((b) => b.text === en.eventHttpAllow).onPress());
  expect(reporter.snapshot()).toMatchObject({
    enabled: true,
    endpoint: 'http://192.168.1.6:18000',
    queue: [],
  });
  expect(shown()).not.toContain(en.eventNotDeliveredYet);
  expect(post).toHaveBeenCalledTimes(1);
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
    tree.root.findAllByType(Button).find(({ props }) => props.children === title);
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

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const answer = (title) => {
    const [, , buttons] = alert.mock.calls.pop();
    expect(buttons).toHaveLength(title === en.eventHttpAllow ? 2 : 3);
    return act(async () =>
      buttons.find(({ text }) => text === title).onPress?.(),
    );
  };
  enter('Bearer Token', '令牌');
  await save();
  expect(hasText(en.eventTokenInvalid)).toBe(true);

  enter('Bearer Token', 'local token');
  await save();
  expect(alert).toHaveBeenLastCalledWith(
    en.eventQueueTitle,
    expect.stringContaining(en.eventQueueInfo),
    expect.any(Array),
  );
  await answer(en.cancel);
  expect(reporter.snapshot().queue).toHaveLength(1);
  expect(post).not.toHaveBeenCalled();

  await save();
  await answer(en.eventQueueSend);
  expect(post).not.toHaveBeenCalled();
  await answer(en.eventHttpAllow);
  expect(hasText(en.eventAddressHeld)).toBe(false);
  expect(
    tree.root.findByProps({ accessibilityLabel: '自动上报到 PXRead' }).props
      .value,
  ).toBe(true);
  expect(reporter.snapshot().queue).toEqual([]);
  expect(post.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ['http://192.168.1.5:18000/api/events/pxview', 'local token'],
  ]);
  act(() => tree.unmount());
});
