import { useState } from 'react';

/**
 * Counts how often the first page of a list has arrived, for the key of its
 * FlatList.
 *
 * A FlatList reports its end once per content height, and only if its last row
 * is rendered by then. The list that was emptied by a refresh may therefore
 * never report the end of a first page that does not fill the screen, and the
 * user cannot scroll to it either. A new FlatList does.
 */
const useFirstPageCount = (loaded) => {
  const isLoaded = !!loaded;
  const [state, setState] = useState({ isLoaded, count: 0 });
  if (state.isLoaded !== isLoaded) {
    setState({ isLoaded, count: isLoaded ? state.count + 1 : state.count });
  }
  return state.count;
};

export default useFirstPageCount;
