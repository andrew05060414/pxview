import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

jest.mock('react-native-paper', () => ({
  useTheme: () => ({ colors: { background: '#000000' } }),
  TextInput: Object.assign(() => null, { Icon: () => null }),
  Button: 'Button',
  Chip: 'Chip',
  Caption: 'Caption',
  Divider: 'Divider',
  Card: Object.assign(({ children }) => children, {
    Content: ({ children }) => children,
  }),
  Subheading: 'Subheading',
}));
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({
    i18n: new Proxy(
      { formatString: (text, ...values) => [text, ...values].join(' ') },
      { get: (target, key) => target[key] || String(key) },
    ),
  }),
}));
jest.mock('../../src/components/BottomInset', () => () => null);
jest.mock('../../src/components/EmptyStateView', () => () => null);
jest.mock('../../src/components/PXListItem', () => 'PXListItem');
jest.mock('../../src/common/helpers/llmClient', () => ({
  ...jest.requireActual('../../src/common/helpers/llmClient'),
  sendChatRequest: jest.fn(),
}));

import { FlatList } from 'react-native';
import { TextInput } from 'react-native-paper';
import { sendChatRequest } from '../../src/common/helpers/llmClient';
import CollectionSearchSection from '../../src/screens/MyPage/MyCollection/CollectionSearchSection';

const createNovel = (id, year, textLength) => ({
  id,
  type: 'novel',
  restrict: 'public',
  title: `Novel ${id}`,
  tags: [],
  userId: '1',
  userName: 'u',
  createDate: `${year}-05-01T00:00:00+09:00`,
  totalBookmarks: 10,
  textLength,
});

test('the AI search uses the year and the length, and drops the sentence', async () => {
  const items = {
    'novel:1': createNovel('1', 2020, 90000),
    'novel:2': createNovel('2', 2024, 90000),
    'novel:3': createNovel('3', 2024, 500),
  };
  const store = createStore(() => ({
    bookmarkLibrary: { items },
    aiSettings: { baseUrl: 'https://ai.example', apiKey: 'key' },
    classifications: { items: {}, categories: [] },
  }));
  const content = '{"type":"novel","year":2024,"minTextLength":50000}';
  sendChatRequest.mockResolvedValue({ choices: [{ message: { content } }] });
  let tree;
  act(() => {
    tree = renderer.create(
      <Provider store={store}>
        <CollectionSearchSection />
      </Provider>,
    );
  });
  const getInput = () => tree.root.findByType(TextInput).props;
  const getIds = () =>
    tree.root.findByType(FlatList).props.data.map(({ id }) => id);

  act(() => getInput().onChangeText('long novels of 2024'));
  const aiButton = tree.root
    .findAllByType('Button')
    .find(({ props }) => props.onPress.name === 'handleOnPressAiSearch');
  await act(async () => aiButton.props.onPress());
  expect(getInput().value).toBe('');
  expect(getIds()).toEqual(['2']);

  const yearChip = tree.root
    .findAllByType('Chip')
    .find(({ props }) => props.children === '2024');
  act(() => yearChip.props.onClose());
  expect(getIds().sort()).toEqual(['1', '2']);
  act(() => tree.unmount());
});
