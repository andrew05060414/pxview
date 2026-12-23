import getIndexAfterListUpdate from '../../src/common/helpers/detailIndex';

const works = (...ids) => ids.map((id) => ({ id }));

describe('getIndexAfterListUpdate', () => {
  test.each([
    ['works added at the end', [1, 2, 3], 1, [1, 2, 3, 4], 1],
    ['works added at the front', [1, 2, 3], 1, [8, 9, 1, 2, 3], 3],
    ['a work before it removed', [1, 2, 3], 2, [2, 3], 1],
    ['the work itself removed', [1, 2, 3, 4], 1, [1, 3, 4], 1],
    ['the last work removed', [1, 2, 3], 2, [1, 2], 1],
    ['a different list', [1, 2, 3], 0, [7, 8], 1],
  ])('%s', (_name, before, index, after, expected) => {
    expect(
      getIndexAfterListUpdate(works(...before), index, works(...after)),
    ).toBe(expected);
  });
});
