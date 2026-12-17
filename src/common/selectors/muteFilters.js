// The mute reducers replace their item arrays on updates/restores. Weak keys let
// every feed share an index without keeping past settings or accounts alive.
const tagIndexes = new WeakMap();
const userIndexes = new WeakMap();
export const EMPTY_ITEMS = [];

function getTagIndex(tags) {
  // Older restores could supply a string; keep its previous includes semantics.
  if (!Array.isArray(tags)) {
    return { has: (value) => tags.includes(value) };
  }
  let index = tagIndexes.get(tags);
  if (!index) {
    index = new Set(tags);
    tagIndexes.set(tags, index);
  }
  return index;
}

function getUserIndex(users) {
  let index = userIndexes.get(users);
  if (!index) {
    index = new Set();
    users.forEach(({ id }) => {
      // Previous comparison was strict equality (unlike Set.has for NaN).
      if (!Number.isNaN(id)) index.add(id);
    });
    userIndexes.set(users, index);
  }
  return index;
}

export function getNonMutedTagsAndUsersItems(isHideMute, items, muteTags, muteUsers) {
  if (!items || !items.length) return EMPTY_ITEMS;
  if (!isHideMute) return items;
  const tags = getTagIndex(muteTags);
  const users = getUserIndex(muteUsers);
  return items.filter(
    (item) =>
      !(users.size && users.has(item.user.id)) &&
      !item.tags.some((tag) => tags.has(tag.name) || tags.has(tag.translated_name)),
  );
}

export function getNonMutedUsersItems(isHideMute, items, muteUsers) {
  if (!items || !items.length) return EMPTY_ITEMS;
  if (!isHideMute) return items;
  const users = getUserIndex(muteUsers);
  return items.filter((item) => !(users.size && users.has(item.user.id)));
}

export function getNonMutedTagsItems(items, muteTags) {
  if (!items || !items.length) return EMPTY_ITEMS;
  const tags = getTagIndex(muteTags);
  return items.filter((item) => !tags.has(item.tag) && !tags.has(item.translated_name));
}
