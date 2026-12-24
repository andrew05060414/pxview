import {
  TOP_OF_PAGE,
  findPositionAt,
  limitPosition,
} from '../../src/common/helpers/novelReadingPosition';

const layout = (y, height, isMounted = true) => ({ y, height, isMounted });

test('findPositionAt gives the block and how far into it the edge is', () => {
  const layouts = [layout(10, 100), layout(110, 200), layout(310, 50)];
  expect(findPositionAt(layouts, 0)).toBe(TOP_OF_PAGE);
  expect(findPositionAt(layouts, 10)).toBe(TOP_OF_PAGE);
  expect(findPositionAt(layouts, 35)).toEqual({ block: 0, offset: 0.25 });
  expect(findPositionAt(layouts, 210)).toEqual({ block: 1, offset: 0.5 });
  // Below the text, and where nothing is known.
  expect(findPositionAt(layouts, 400)).toBeNull();
  expect(findPositionAt([], 0)).toBeNull();
});

test('findPositionAt only uses an old layout where no mounted block is', () => {
  const layouts = [layout(10, 100, false), layout(60, 200), undefined];
  expect(findPositionAt(layouts, 80)).toEqual({ block: 1, offset: 0.1 });
  expect(findPositionAt(layouts, 35)).toEqual({ block: 0, offset: 0.25 });
});

test('limitPosition keeps a place inside the text', () => {
  expect(limitPosition({ block: 2, offset: 0.4 }, 3)).toEqual({
    block: 2,
    offset: 0.4,
  });
  expect(limitPosition({ block: 3, offset: 0.4 }, 3)).toEqual({
    block: 2,
    offset: 1,
  });
  expect(limitPosition({ block: 1, offset: 7 }, 3)).toEqual({
    block: 1,
    offset: 1,
  });
  expect(limitPosition({ block: 1 }, 3)).toEqual({ block: 1, offset: 0 });
  [null, {}, { block: -1 }, { block: '2' }, { block: NaN }].forEach((place) =>
    expect(limitPosition(place, 3)).toBe(TOP_OF_PAGE),
  );
  expect(limitPosition({ block: 2, offset: 0.4 }, 0)).toBe(TOP_OF_PAGE);
});
