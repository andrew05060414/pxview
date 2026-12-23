// The index of the work to show when the list behind a detail page changes:
// the same work, or the next one when it left the list, or else the last one.
const getIndexAfterListUpdate = (prevItems, index, items) => {
  const indexById = new Map(items.map(({ id }, i) => [id, i]));
  const next = prevItems.slice(index).find(({ id }) => indexById.has(id));
  return next ? indexById.get(next.id) : items.length - 1;
};

export default getIndexAfterListUpdate;
