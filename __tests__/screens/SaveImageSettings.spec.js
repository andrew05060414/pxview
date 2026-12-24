import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import SaveImageSettings from '../../src/screens/MyPage/SaveImageSettings';
import SaveImageFileNameModal from '../../src/containers/SaveImageFileNameModal';
import {
  SAVE_FILE_NAME_FORMAT,
  SAVE_FILE_NAME_USER_FOLDER_FORMAT,
} from '../../src/common/constants';

const mockSettings = {
  userFolderName: SAVE_FILE_NAME_USER_FOLDER_FORMAT.USER_ID,
  fileName: SAVE_FILE_NAME_FORMAT.WORK_ID,
  isCreateMangaFolder: true,
};

jest.mock('react-redux', () => ({
  connect: (mapState) => (Component) => (props) =>
    (
      <Component
        {...props}
        {...(mapState ? mapState({ saveImageSettings: mockSettings }) : {})}
      />
    ),
}));
jest.mock('react-native-paper', () => ({
  withTheme: (Component) => (props) =>
    <Component {...props} theme={{ colors: {} }} />,
  Dialog: Object.assign(({ children }) => children, {
    Title: 'Title',
    Content: 'Content',
    Actions: 'Actions',
  }),
  Switch: 'Switch',
  useTheme: () => ({ colors: {} }),
  Divider: 'Divider',
  Button: 'Button',
  Text: 'Text',
}));
jest.mock('../../src/components/Localization', () => ({
  connectLocalization: (Component) => (props) =>
    (
      <Component
        {...props}
        i18n={{
          saveImageFileName: 'file name',
          saveImageNameWorkId: 'work id',
          saveImageFolderNameUserId: 'user id',
          saveImageCreateFolderForManga: 'manga folder',
          saveImageUserFolderName: 'user folder',
        }}
      />
    ),
}));
jest.mock('../../src/components/PXListItem', () => 'PXListItem');
jest.mock('../../src/components/PXDropdown', () => 'PXDropdown');
jest.mock('../../src/styles', () => ({ globalStyles: {} }));

const render = (element) => {
  let tree;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
};

describe.each([
  // iOS saves into the photo library, where folders have no effect
  ['ios', ['file name: work id'], ['file name'], 0],
  [
    'android',
    ['file name: user id/work id', 'manga folder: undefined'],
    ['user folder', 'file name'],
    1,
  ],
])('image saving options on %s', (os, listItems, dropdowns, switches) => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    Platform.OS = os;
  });

  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('lists only options that work', () => {
    const items = render(<SaveImageSettings />).findAllByType('PXListItem');

    expect(
      items.map(({ props }) => `${props.title}: ${props.description}`),
    ).toEqual(listItems);
  });

  it('offers only name parts that work', () => {
    const root = render(<SaveImageFileNameModal {...mockSettings} />);

    expect(
      root.findAllByType('PXDropdown').map(({ props }) => props.label),
    ).toEqual(dropdowns);
    expect(root.findAllByType('Switch')).toHaveLength(switches);
  });
});
