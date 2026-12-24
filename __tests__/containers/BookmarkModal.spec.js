import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';
import PXTouchable from '../../src/components/PXTouchable';
import BookmarkModal from '../../src/containers/BookmarkModal';
import { LocalizationContext } from '../../src/components/Localization/LocalizationProvider';
import { BOOKMARK_TYPES } from '../../src/common/constants';
import en from '../../src/common/constants/strings/en.json';

jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

const i18n = { ...en, formatString: (text) => text };

const createTags = (count) =>
  Array.from({ length: count }, (_, i) => ({
    name: `tag${i}`,
    is_registered: true,
  }));

describe('BookmarkModal', () => {
  let tree;
  let onPressBookmark;

  const render = (tags) => {
    onPressBookmark = jest.fn();
    act(() => {
      tree = renderer.create(
        <LocalizationContext.Provider value={{ i18n, lang: 'en' }}>
          <BookmarkModal
            id={1}
            isBookmark
            item={{ tags, restrict: 'public' }}
            loading={false}
            loaded
            onRetry={jest.fn()}
            onPressBookmark={onPressBookmark}
            onPressRemoveBookmark={jest.fn()}
            onModalClose={jest.fn()}
          />
        </LocalizationContext.Provider>,
      );
    });
  };

  const getInput = () => tree.root.findByType(TextInput);

  const addTag = (name) => {
    act(() => getInput().props.onChangeText(name));
    expect(getInput().props.value).toBe(name);
    const addButton = tree.root
      .findAllByType(PXTouchable)
      .find((button) => button.findAllByProps({ name: 'plus' }).length);
    act(() => addButton.props.onPress());
  };

  afterEach(() => {
    act(() => tree.unmount());
  });

  test('empties the tag field after the tag was added', () => {
    render([]);
    addTag('cat');
    expect(getInput().props.value).toBe('');
    addTag('dog');

    const save = tree.root.findAllByType(PXTouchable).pop();
    act(() => save.props.onPress());
    expect(onPressBookmark).toHaveBeenCalledWith(1, BOOKMARK_TYPES.PUBLIC, [
      'dog',
      'cat',
    ]);
  });

  test('an unselected tag cannot be added as the 11th either', () => {
    render([...createTags(10), { name: 'cat', is_registered: false }]);
    addTag('cat');
    const save = tree.root.findAllByType(PXTouchable).pop();
    act(() => save.props.onPress());
    expect(onPressBookmark.mock.calls[0][2]).toHaveLength(10);
    expect(onPressBookmark.mock.calls[0][2]).not.toContain('cat');
  });

  test('empties the tag field when no more tags are allowed', () => {
    render(createTags(10));
    addTag('cat');
    expect(getInput().props.value).toBe('');
  });
});
