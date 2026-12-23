import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { reporter } from '../../src/common/helpers/pxviewEvents';
import EventSettings from '../../src/screens/MyPage/EventSettings';

jest.mock('../../src/components/Localization', () => ({
  useLocalization: () => ({ i18n: { eventDeliveryFailed: 'NOT DELIVERED' } }),
}));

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
