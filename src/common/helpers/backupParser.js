const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isValidStringItem = (item) => typeof item === 'string';

const isValidMuteUserItem = (item) =>
  isPlainObject(item) &&
  (typeof item.id === 'string' ||
    (typeof item.id === 'number' && Number.isFinite(item.id))) &&
  String(item.id).trim().length > 0;

export const PLAIN_OBJECT_SLICES = [
  'readingSettings',
  'saveImageSettings',
  'initialScreenSettings',
  'likeButtonSettings',
  'trendingSearchSettings',
  'muteSettings',
  'novelSettings',
  'novelRankingSettings',
  'theme',
];

export const BACKUP_DATA_KEYS = [
  'readingSettings',
  'saveImageSettings',
  'initialScreenSettings',
  'likeButtonSettings',
  'trendingSearchSettings',
  'highlightTags',
  'muteSettings',
  'muteTags',
  'muteUsers',
  'novelSettings',
  'novelRankingSettings',
  'theme',
  'searchHistory',
];

export const normalizeItemsSlice = (
  value,
  itemValidator = isValidStringItem,
) => {
  if (value === undefined || value === null) {
    return { valid: true, normalized: null };
  }
  const items = Array.isArray(value)
    ? value
    : isPlainObject(value) && Array.isArray(value.items)
      ? value.items
      : null;
  if (!items || !items.every((item) => itemValidator(item))) {
    return { valid: false, normalized: null };
  }
  return { valid: true, normalized: { items: [...items] } };
};

export const isValidBackupPayloadData = (data) => {
  if (!isPlainObject(data)) {
    return false;
  }
  for (let i = 0; i < PLAIN_OBJECT_SLICES.length; i += 1) {
    const val = data[PLAIN_OBJECT_SLICES[i]];
    if (val !== undefined && val !== null && !isPlainObject(val)) {
      return false;
    }
  }
  if (
    data.searchHistory !== undefined &&
    data.searchHistory !== null &&
    (!isPlainObject(data.searchHistory) ||
      !Array.isArray(data.searchHistory.items) ||
      !data.searchHistory.items.every((item) => isValidStringItem(item)))
  ) {
    return false;
  }
  if (!normalizeItemsSlice(data.highlightTags, isValidStringItem).valid) {
    return false;
  }
  if (!normalizeItemsSlice(data.muteTags, isValidStringItem).valid) {
    return false;
  }
  if (!normalizeItemsSlice(data.muteUsers, isValidMuteUserItem).valid) {
    return false;
  }
  return true;
};

/**
 * Parse and validate a backup JSON payload before dispatching any restore actions.
 * Returns normalized slices only for keys present in the backup so missing keys
 * leave existing user settings untouched.
 */
export const parseAndValidateBackup = (rawContent) => {
  if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
    return { valid: false, error: 'INVALID_JSON', data: null };
  }
  let parsedData;
  try {
    parsedData = JSON.parse(rawContent);
  } catch (_err) {
    return { valid: false, error: 'INVALID_JSON', data: null };
  }
  if (!isPlainObject(parsedData) || !isValidBackupPayloadData(parsedData.data)) {
    return { valid: false, error: 'INVALID_FORMAT', data: null };
  }

  const rawData = parsedData.data;
  const normalizedData = {};

  PLAIN_OBJECT_SLICES.forEach((key) => {
    if (rawData[key] !== undefined && rawData[key] !== null) {
      normalizedData[key] = rawData[key];
    }
  });

  const highlightTagsNorm = normalizeItemsSlice(
    rawData.highlightTags,
    isValidStringItem,
  );
  if (highlightTagsNorm.normalized) {
    normalizedData.highlightTags = highlightTagsNorm.normalized;
  }

  const muteTagsNorm = normalizeItemsSlice(rawData.muteTags, isValidStringItem);
  if (muteTagsNorm.normalized) {
    normalizedData.muteTags = muteTagsNorm.normalized;
  }

  const muteUsersNorm = normalizeItemsSlice(
    rawData.muteUsers,
    isValidMuteUserItem,
  );
  if (muteUsersNorm.normalized) {
    normalizedData.muteUsers = muteUsersNorm.normalized;
  }

  if (rawData.searchHistory !== undefined && rawData.searchHistory !== null) {
    normalizedData.searchHistory = {
      items: [...rawData.searchHistory.items],
    };
  }

  return {
    valid: true,
    error: null,
    appVersion:
      parsedData.appVersion !== undefined ? parsedData.appVersion : null,
    createdAt: parsedData.createdAt !== undefined ? parsedData.createdAt : null,
    data: normalizedData,
  };
};
