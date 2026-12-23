// The index of the work to show when the list behind a detail page changes:
// the same work, or the next one when it left the list, or else the last one.
const getIndexAfterListUpdate = (prevItems, index, items) => {
  const ids = new Set(items.map(({ id }) => id));
  const remainingBefore = prevItems
    .slice(0, index)
    .filter(({ id }) => ids.has(id)).length;
  return Math.min(remainingBefore, items.length - 1);
};

export default getIndexAfterListUpdate;
