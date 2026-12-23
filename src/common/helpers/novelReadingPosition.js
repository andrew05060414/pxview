// A place on a page of a novel: the block at the top edge of the screen, and
// how far into that block the edge is, from 0 to 1. Pixels would be wrong after
// a change of the font size, the line height or the window width.
export const TOP_OF_PAGE = Object.freeze({ block: 0, offset: 0 });

const OFFSET_PRECISION = 1e5;

// Layouts are rounded to device pixels, so neighbouring blocks can overlap or
// leave a gap by less than this.
const ROUNDING_ERROR = 0.5;

export const isTopOfPage = ({ block, offset }) => !block && !offset;

// The nearest place that exists on a page with `blockCount` blocks. A block
// that is gone was at the end of the page.
export const limitPosition = (position, blockCount) => {
  const { block, offset } = position || {};
  if (!Number.isInteger(block) || block < 0 || !(blockCount > 0)) {
    return TOP_OF_PAGE;
  }
  if (block >= blockCount) {
    return { block: blockCount - 1, offset: 1 };
  }
  return {
    block,
    offset: Number.isFinite(offset) ? Math.min(Math.max(offset, 0), 1) : 0,
  };
};

// The place at `y`, in the coordinates of the layouts. A block that is not
// mounted has the layout it had last, which only counts where no mounted block
// is. Returns null while no block is measured there.
export const findPositionAt = (blockLayouts, y) => {
  let found = -1;
  let first = -1;
  blockLayouts.forEach((layout, block) => {
    if (!layout || !(layout.height > 0)) {
      return;
    }
    if (first === -1) {
      first = block;
    }
    if (
      y >= layout.y - ROUNDING_ERROR &&
      y <= layout.y + layout.height + ROUNDING_ERROR &&
      (found === -1 || layout.isMounted || !blockLayouts[found].isMounted)
    ) {
      found = block;
    }
  });
  if (first === 0 && y <= blockLayouts[0].y) {
    return TOP_OF_PAGE;
  }
  if (found === -1) {
    return null;
  }
  const { y: top, height } = blockLayouts[found];
  const offset = Math.min(Math.max((y - top) / height, 0), 1);
  return {
    block: found,
    offset: Math.round(offset * OFFSET_PRECISION) / OFFSET_PRECISION,
  };
};
