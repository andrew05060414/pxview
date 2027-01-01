import { SCREENS } from '../constants';
import {
  BOOKMARK_ILLUST,
  BOOKMARK_NOVEL,
  FOLLOW_USER,
  MUTE_TAGS,
  MUTE_USERS,
  READING_PROGRESS,
  SEARCH_ILLUSTS,
  SEARCH_NOVELS,
  SEARCH_USERS,
  UNBOOKMARK_ILLUST,
  UNBOOKMARK_NOVEL,
  UNFOLLOW_USER,
} from '../constants/actionTypes';
import { reporter } from './pxviewEvents';

// Where a work or an author was opened from.
const SURFACES = {
  [SCREENS.Recommended]: 'recommended',
  [SCREENS.RecommendedUsers]: 'recommended',
  [SCREENS.RankingPreview]: 'ranking',
  [SCREENS.Ranking]: 'ranking',
  [SCREENS.NovelRanking]: 'ranking',
  [SCREENS.Trending]: 'trending',
  [SCREENS.SearchResult]: 'search',
  // This tab only lists works of followed authors.
  [SCREENS.NewWorks]: 'following',
  [SCREENS.MyConnection]: 'following',
  [SCREENS.UserFollowing]: 'following',
  [SCREENS.FollowingInsights]: 'following',
  [SCREENS.UserDetail]: 'author_profile',
  [SCREENS.UserIllusts]: 'author_profile',
  [SCREENS.UserMangas]: 'author_profile',
  [SCREENS.UserNovels]: 'author_profile',
  [SCREENS.UserBookmarkIllusts]: 'bookmark',
  [SCREENS.UserBookmarkNovels]: 'bookmark',
  [SCREENS.MyCollection]: 'bookmark',
  [SCREENS.CollectionStats]: 'bookmark',
  [SCREENS.Detail]: 'related',
  [SCREENS.RelatedIllusts]: 'related',
  [SCREENS.NovelDetail]: 'series',
  [SCREENS.NovelSeries]: 'series',
  [SCREENS.BrowsingHistory]: 'history',
};
// These open a work by its id, as a link does, although it was tapped in a list.
const OPENS_BY_ID = [SCREENS.MyCollection, SCREENS.CollectionStats];
const QUICK_EXIT_MS = { work: 5000, author: 5000, reader: 10000 };
const LEAVE_TYPES = {
  work: 'leave',
  author: 'leave',
  reader: 'read_leave',
  list: 'browse',
};
// Passing through a tab is not browsing it.
const MIN_BROWSE_MS = 1000;

const newId = () =>
  [Date.now(), Math.random() * 2 ** 48, Math.random() * 2 ** 48]
    .map((part) => Math.floor(part).toString(36))
    .join('-');

const leafOf = (route) => {
  const { state } = route;
  if (!state?.routes?.length) return route;
  return leafOf(state.routes[state.index ?? state.routes.length - 1]);
};

// Half an emoji at the end would make PXRead refuse the event.
const clip = (text) => text?.slice(0, 200).replace(/[\ud800-\udbff]$/, '');

const toId = (value) => {
  const id = parseInt(value, 10);
  return id > 0 ? id : undefined;
};

const surfaceOf = (leaf) => (leaf && SURFACES[leaf.name]) || 'other';

// What a screen shows. A work is found the way its detail page does.
const contentOf = ({ name, params = {} }) => {
  const listed = params.items?.[params.index];
  switch (name) {
    case SCREENS.Detail: {
      const direct = toId(params.illust_id ?? params.illustId ?? params.id);
      return {
        kind: 'work',
        itemType: 'illust',
        itemId: direct ?? listed?.id,
        byId: !!direct,
      };
    }
    case SCREENS.NovelDetail: {
      const direct = toId(params.id ?? params.novelId);
      return {
        kind: 'work',
        itemType: 'novel',
        itemId: direct ?? listed?.id,
        byId: !!direct,
      };
    }
    case SCREENS.NovelReader:
      return {
        kind: 'reader',
        itemType: 'novel',
        itemId: toId(params.novelId),
      };
    case SCREENS.UserDetail:
      return {
        kind: 'author',
        itemType: 'author',
        itemId: toId(params.userId ?? params.uid ?? params.id),
        byId: !params.userId,
      };
    default:
      return SURFACES[name] ? { kind: 'list' } : {};
  }
};

// Every open screen from the bottom up, each with where it was opened from.
const describe = (state) => {
  const shown = [];
  let root;
  state.routes
    .slice(0, (state.index ?? state.routes.length - 1) + 1)
    .forEach((route) => {
      const leaf = leafOf(route);
      // Pictures of the work below, not a place of their own.
      if (leaf.name === SCREENS.ImagesViewer) {
        if (shown.length) shown[shown.length - 1].isLookedInto = true;
        return;
      }
      const below = shown[shown.length - 1];
      const content = contentOf(leaf);
      const isLink = !!content.byId && !OPENS_BY_ID.includes(below?.leaf.name);
      let surface = surfaceOf(leaf);
      let screen = leaf.name;
      if (content.kind === 'reader' && below?.itemId === content.itemId) {
        ({ surface, screen } = below);
      } else if (content.kind && content.kind !== 'list') {
        surface = isLink ? 'link' : surfaceOf(below?.leaf);
        screen = below?.leaf.name;
      }
      if (isLink) root = 'link';
      else if (!root && SURFACES[leaf.name]) root = surfaceOf(leaf);
      const isKnown = content.kind === 'list' || !!content.itemId;
      shown.push({
        ...content,
        kind: isKnown ? content.kind : undefined,
        leaf,
        below: below?.leaf.name,
        key: [leaf.key, content.itemType, content.itemId].join(':'),
        surface,
        screen,
        root: root ?? 'other',
        trigger: isLink ? 'link' : 'tap',
        position: isLink ? undefined : leaf.params?.index,
        sourceAuthorId:
          surfaceOf(below?.leaf) === 'author_profile'
            ? toId(below.leaf.params?.userId ?? below.leaf.params?.uid)
            : undefined,
      });
    });
  return shown;
};

export function createActivityTracker(emit, isRecording = () => true) {
  let getState = () => ({});
  // Open visits by screen and work. One goes on while another covers it.
  const visits = new Map();
  let current;
  let shown = [];
  let navigation;
  let wasRecording = false;
  let isInBackground = false;

  const send = (type, fields) =>
    emit({ id: newId(), type, ts: new Date().toISOString(), ...fields });

  const sourceOf = (screen) =>
    screen && {
      source_surface: screen.surface,
      source_screen: screen.screen,
      root_surface: screen.root,
      source_author_id: screen.sourceAuthorId,
    };

  const isFollowed = (id) => {
    const { entities } = getState();
    return (
      entities?.users?.[id]?.is_followed ??
      entities?.userProfiles?.[id]?.user?.is_followed
    );
  };

  const itemFields = (itemType, itemId) => {
    const { entities } = getState();
    if (itemType === 'author') {
      const user =
        entities?.users?.[itemId] ?? entities?.userProfiles?.[itemId]?.user;
      return {
        item_type: itemType,
        item_id: itemId,
        author_id: itemId,
        author_followed: isFollowed(itemId),
        title: clip(user?.name),
      };
    }
    const item =
      entities?.[itemType === 'novel' ? 'novels' : 'illusts']?.[itemId];
    const authorId = item?.user?.id ?? item?.user;
    return {
      item_type: itemType,
      item_id: itemId,
      author_id: authorId,
      author_followed: authorId && isFollowed(authorId),
      bookmarked: item?.is_bookmarked,
      title: clip(item?.title),
      tags: item?.tags
        ?.map((tag) => tag?.name ?? tag)
        .filter((tag) => typeof tag === 'string' && tag.length <= 64)
        .slice(0, 30),
    };
  };

  const pause = () => {
    if (current?.since === undefined) return;
    current.total += Math.max(0, Date.now() - current.since);
    current.since = undefined;
  };
  const resume = () => {
    if (current && !isInBackground) current.since = Date.now();
  };

  const report = (visit, isFinal) => {
    const { screen, total } = visit;
    if (screen.kind === 'list' && total < MIN_BROWSE_MS) return;
    visit.reported = total;
    const isReader = screen.kind === 'reader';
    send(LEAVE_TYPES[screen.kind], {
      ...sourceOf(screen),
      ...(screen.itemId && itemFields(screen.itemType, screen.itemId)),
      visit_id: visit.id,
      duration_ms: total,
      final: isFinal,
      ...(screen.kind !== 'list' && {
        quick_exit:
          isFinal && !visit.isEngaged && total < QUICK_EXIT_MS[screen.kind],
      }),
      ...(isReader && {
        progress_start: visit.progressStart,
        progress: visit.progress,
        completed: visit.isCompleted,
      }),
    });
  };

  const open = (screen, trigger) => {
    const visit = { id: newId(), screen, total: 0, isEngaged: false };
    if (screen.kind === 'reader') {
      const saved = getState().readingProgressInfo?.byId?.[screen.itemId];
      if (Number.isFinite(saved?.tenths)) {
        visit.progressStart = saved.tenths / 10;
        visit.progress = visit.progressStart;
        visit.step = Math.floor(visit.progress / 10);
      }
    }
    if (screen.kind !== 'list') {
      send(screen.kind === 'reader' ? 'read_start' : 'open', {
        ...sourceOf(screen),
        ...itemFields(screen.itemType, screen.itemId),
        visit_id: visit.id,
        trigger,
        position: screen.position,
        progress_start: visit.progressStart,
      });
    }
    return visit;
  };

  const onProgress = (novelId, info) => {
    const visit = [...visits.values()].find(
      ({ screen }) =>
        screen.kind === 'reader' && String(screen.itemId) === String(novelId),
    );
    if (!visit || !Number.isFinite(info?.tenths)) return;
    visit.progress = info.tenths / 10;
    visit.isCompleted = !!visit.isCompleted || !!info.completed;
    const step = Math.floor(visit.progress / 10);
    if (visit.progressStart === undefined) {
      visit.progressStart = visit.progress;
    } else if (step !== visit.step) {
      send('read_progress', {
        ...sourceOf(visit.screen),
        item_type: 'novel',
        item_id: visit.screen.itemId,
        visit_id: visit.id,
        progress: visit.progress,
        completed: visit.isCompleted,
      });
    }
    visit.step = step;
  };

  // The place of an action that is not tied to a visit, such as the heart in a
  // list.
  const source = () => sourceOf(shown[shown.length - 1]);

  const onNavigation = (state) => {
    if (!state?.routes?.length) return;
    navigation = state;
    wasRecording = isRecording();
    if (!wasRecording) {
      visits.clear();
      current = undefined;
      shown = [];
      return;
    }
    shown = describe(state);
    const top = shown[shown.length - 1];
    const next = top?.kind ? visits.get(top.key) : undefined;
    if (!next || next !== current) pause();
    const open_ = new Set(shown.map(({ key }) => key));
    let trigger = top?.trigger;
    visits.forEach((visit, key) => {
      if (open_.has(key)) {
        // Something was opened on top of it.
        if (key !== top.key) visit.isEngaged = true;
        return;
      }
      // The same detail page now shows another work.
      if (top?.kind && visit.screen.leaf.key === top.leaf.key) {
        trigger = 'swipe';
      }
      report(visit, true);
      visits.delete(key);
    });
    if (!top?.kind) {
      current = undefined;
      return;
    }
    if (!next) {
      current = open(top, trigger);
      visits.set(top.key, current);
      resume();
    } else if (next !== current) {
      current = next;
      resume();
    }
    if (top.isLookedInto) current.isEngaged = true;
  };

  // Not a quick exit when it was bookmarked or its author followed.
  const engage = (itemType, itemId) => {
    if (!current?.screen.itemId) return;
    const { itemType: type, itemId: id } = current.screen;
    if (
      (type === itemType && String(id) === String(itemId)) ||
      (itemType === 'author' &&
        String(itemFields(type, id).author_id) === String(itemId))
    ) {
      current.isEngaged = true;
    }
  };

  return {
    source,
    onNavigation,
    // Starts with the open screen when switched on, and forgets it all when
    // switched off.
    onSettings() {
      if (isRecording() !== wasRecording) onNavigation(navigation);
    },
    onAppState(status) {
      if (status === 'background' && !isInBackground) {
        pause();
        isInBackground = true;
        // The system may end the app without another word.
        visits.forEach((visit) => {
          if (visit.total !== (visit.reported ?? 0)) report(visit, false);
        });
      } else if (status === 'active' && isInBackground) {
        isInBackground = false;
        resume();
      }
    },
    middleware: (store) => {
      getState = store.getState;
      const other = (type, itemType, itemId, fields) =>
        send(type, {
          source_surface: 'other',
          ...source(),
          ...(itemId && itemFields(itemType, itemId)),
          item_type: itemType,
          ...fields,
        });
      const search = (target, { word, options, nextUrl, refreshing }) => {
        // Later pages and pull to refresh are the same search.
        if (nextUrl || refreshing) return;
        // The result screen mounts, and searches, before it is reported here.
        const top = shown[shown.length - 1];
        const isShown = top?.leaf.name === SCREENS.SearchResult;
        send('search', {
          source_surface: 'search',
          source_screen: isShown ? top.below : top?.leaf.name,
          root_surface: top?.root,
          search: {
            word: clip(String(word ?? '')),
            target,
            filters: Object.fromEntries(
              Object.entries(options ?? {})
                .filter(([, value]) => value != null && value !== '')
                .map(([key, value]) => [
                  key,
                  ['number', 'boolean'].includes(typeof value)
                    ? value
                    : clip(
                        typeof value === 'object'
                          ? JSON.stringify(value)
                          : String(value),
                      ),
                ]),
            ),
          },
        });
      };
      const handlers = {
        // The tap counts. The answer may come after the work was closed.
        [BOOKMARK_NOVEL.REQUEST]: ({ novelId }) => engage('novel', novelId),
        [BOOKMARK_ILLUST.REQUEST]: ({ illustId }) => engage('illust', illustId),
        [FOLLOW_USER.REQUEST]: ({ userId }) => engage('author', userId),
        [SEARCH_NOVELS.REQUEST]: (payload) => search('novel', payload),
        [SEARCH_ILLUSTS.REQUEST]: (payload) => search('illust', payload),
        [SEARCH_USERS.REQUEST]: (payload) => search('user', payload),
        [UNBOOKMARK_NOVEL.SUCCESS]: ({ novelId }) =>
          other('unbookmark', 'novel', novelId, { bookmarked: false }),
        [UNBOOKMARK_ILLUST.SUCCESS]: ({ illustId }) =>
          other('unbookmark', 'illust', illustId, { bookmarked: false }),
        [UNFOLLOW_USER.SUCCESS]: ({ userId }) =>
          other('unfollow', 'author', userId, { author_followed: false }),
        [MUTE_USERS.ADD]: ({ item }) =>
          other('mute', 'author', item.id, { title: clip(item.name) }),
        [MUTE_USERS.REMOVE]: ({ id }) => other('unmute', 'author', id),
        [MUTE_TAGS.ADD]: ({ item }) =>
          other('mute', 'tag', undefined, {
            tags: [String(item?.name ?? item)],
          }),
        [MUTE_TAGS.REMOVE]: ({ item }) =>
          other('unmute', 'tag', undefined, {
            tags: [String(item?.name ?? item)],
          }),
      };
      return (next) => (action) => {
        // Collecting must never break what the user does.
        try {
          const { type, payload, meta } = action;
          const epoch = meta?.entityRequest?.epoch;
          const isOldSession =
            epoch !== undefined &&
            epoch !== (getState().entities?.flagSync?.epoch ?? 0);
          if (type === READING_PROGRESS.SET || type === READING_PROGRESS.EDIT) {
            onProgress(payload.novelId, meta?.bookInfo);
          } else if (!isOldSession && handlers[type]) {
            handlers[type](payload);
          }
        } catch (e) {}
        return next(action);
      };
    },
  };
}

export const activityTracker = createActivityTracker(
  reporter.record,
  reporter.isRecording,
);
reporter.subscribe(activityTracker.onSettings);
