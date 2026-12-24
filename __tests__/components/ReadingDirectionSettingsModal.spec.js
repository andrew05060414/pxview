import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { WORK_TYPES } from '../../src/common/constants';

jest.mock('react-redux', () => ({ useDispatch: () => jest.fn() }));
jest.mock('../../src/components/SingleChoiceDialog', () => 'SingleChoiceDialog');
jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({
    i18n: {
      readingSettingsDirectionImage: 'Image reading direction',
      readingSettingsDirectionNovel: 'Novel reading direction',
    },
  }),
}));

import ReadingDirectionSettingsModal from '../../src/containers/ReadingDirectionSettingsModal';

test.each([
  [WORK_TYPES.IMAGE, 'Image reading direction'],
  [WORK_TYPES.NOVEL, 'Novel reading direction'],
])('the %s direction dialog is titled "%s"', (type, title) => {
  let tree;
  act(() => {
    tree = renderer.create(<ReadingDirectionSettingsModal type={type} />);
  });
  expect(tree.root.findByType('SingleChoiceDialog').props.title).toBe(title);
});
