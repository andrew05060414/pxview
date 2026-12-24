import { MUTE_USERS } from '../constants/actionTypes';

// Set by the storage migration while an old mute list could not be imported
// completely. What the user removes until then must not come back with it.
const noteRemoval = (state, change) =>
  state.legacyReplay && state.legacyReplay.status === 'pending'
    ? { legacyReplay: { ...state.legacyReplay, ...change } }
    : null;

export default function muteTags(
  state = {
    items: [],
  },
  action = {},
) {
  switch (action.type) {
    case MUTE_USERS.ADD: {
      let newItems;
      const { items } = state;
      const newItem = action.payload.item;
      if (items && items.length) {
        if (items.some((item) => item.id !== newItem.id)) {
          newItems = [newItem, ...items.slice(0, 200)];
        } else {
          newItems = [...items];
        }
      } else {
        newItems = [newItem];
      }
      return {
        ...state,
        items: newItems,
      };
    }
    case MUTE_USERS.REMOVE:
      return {
        ...state,
        items: state.items.filter((item) => item.id !== action.payload.id),
        ...noteRemoval(state, {
          removed: [
            ...(state.legacyReplay?.removed || []),
            String(action.payload.id).trim(),
          ],
        }),
      };
    case MUTE_USERS.CLEAR:
      return {
        ...state,
        items: [],
        ...noteRemoval(state, { cleared: true }),
      };
    case MUTE_USERS.RESTORE: {
      const restored = action.payload && action.payload.state;
      const validItems =
        restored && Array.isArray(restored.items)
          ? restored.items.filter(
              (item) =>
                Boolean(item) &&
                typeof item === 'object' &&
                !Array.isArray(item) &&
                (typeof item.id === 'string' ||
                  (typeof item.id === 'number' && Number.isFinite(item.id))) &&
                String(item.id).trim().length > 0,
            )
          : state.items;
      return {
        ...state,
        items: validItems,
        ...(validItems !== state.items && noteRemoval(state, { cleared: true })),
      };
    }
    default:
      return state;
  }
}
