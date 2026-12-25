// Device-local display data only. Never derive a precise percent from an old
// list index or show strings, cover data or titles from the progress store.
export const validBookId = (id) =>
  (typeof id === 'string' || Number.isSafeInteger(id)) && /^[1-9][0-9]*$/.test(String(id));

export const hasBookAnchor = (place) =>
  Boolean(place && ((Number.isInteger(place.page) && place.page >= 0) ||
    (Number.isInteger(place.pageIndex) && place.pageIndex >= 0)));

export const readBookInfo = (entry) => {
  if (!entry || !(entry.tenths === null || (Number.isInteger(entry.tenths) &&
      entry.tenths >= 0 && entry.tenths <= 1000)) || typeof entry.completed !== 'boolean' ||
      (entry.completed && entry.tenths < 970) || (entry.tenths === 1000 && !entry.completed) ||
      !Number.isSafeInteger(entry.updatedAt) || entry.updatedAt < 0) return null;
  if (Object.keys(entry).length === 3 && ['tenths', 'completed', 'updatedAt']
    .every((key) => Object.prototype.hasOwnProperty.call(entry, key))) return entry;
  return { tenths: entry.tenths, completed: entry.completed, updatedAt: entry.updatedAt };
};

export const bookProgress = (page, count, ratio, measuredEnd, measured) => {
  if (!Number.isInteger(page) || !Number.isInteger(count) || count < 1 ||
      page < 0 || page >= count || !Number.isFinite(ratio)) return null;
  const tenths = page === count - 1 && measuredEnd === true ? 1000 : Math.min(999,
    Math.floor((1000 * (page + Math.min(1, Math.max(0, ratio)))) / count));
  return { tenths, completed: (measured === true || measuredEnd === true) && tenths >= 970 };
};

export const displayPercent = (entry) => (entry.tenths / 10).toFixed(1).replace(/\.0$/, '');

// Keep anchors and their display metadata together. Legacy rows with no known
// timestamp are evicted first; no new timestamps are invented on rehydrate.
export const limitBookHistory = (state, keep) => {
  const places = state.readingProgress;
  const info = state.readingProgressInfo.byId;
  const keys = Array.from(new Set([...Object.keys(places), ...Object.keys(info)]));
  if (keys.length <= 500) return state;
  const other = keys.filter((key) => key !== String(keep));
  const time = (key) => readBookInfo(info[key])?.updatedAt ?? -1;
  const live = other.filter((key) => (places[key] || info[key]))
    .sort((a, b) => time(b) - time(a) || a.localeCompare(b));
  const retained = new Set([String(keep), ...live.slice(0, 499)]);
  const select = (rows) => Object.fromEntries(
    Object.entries(rows).filter(([key, row]) => row && retained.has(key)),
  );
  return { ...state, readingProgress: select(places),
    readingProgressInfo: { ...state.readingProgressInfo, byId: select(info) } };
};
