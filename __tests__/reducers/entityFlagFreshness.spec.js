jest.mock('react-native-offline', () => ({ reducer: (state = {}) => state }));
jest.mock('../../src/common/helpers/i18n', () => ({ getLanguage: () => 'en' }));

import entities from '../../src/common/reducers/entities';
import rootReducer from '../../src/common/reducers';
import { getEntityRequestContext, withEntityRequest } from '../../src/common/helpers/entityRequest';
import {
  BOOKMARK_ILLUST, UNBOOKMARK_ILLUST,
  BOOKMARK_NOVEL, UNBOOKMARK_NOVEL,
  FOLLOW_USER, UNFOLLOW_USER,
  AUTH_LOGOUT, AUTH_LOGIN, WALKTHROUGH_ILLUSTS,
} from '../../src/common/constants/actionTypes';

const read = (state) => getEntityRequestContext({ entities: state });
const merge = (state, content, request = read(state)) => entities(
  state,
  withEntityRequest(request, { type: 'test/READ_SUCCESS', payload: { entities: content } }),
);
const initial = () => entities(undefined, { type: '@@INIT' });
const answer = (request, type, saved) => ({
  type, payload: request.payload, meta: { request, ...(saved === undefined ? {} : { saved }) },
});

const cases = [
  ['illusts', 'illustId', 'is_bookmarked', BOOKMARK_ILLUST, UNBOOKMARK_ILLUST],
  ['novels', 'novelId', 'is_bookmarked', BOOKMARK_NOVEL, UNBOOKMARK_NOVEL],
  ['users', 'userId', 'is_followed', FOLLOW_USER, UNFOLLOW_USER],
];

describe.each(cases)('%s confirmed flag revision', (type, idName, flag, add, remove) => {
  const content = (value, title = 'first') => ({ [type]: { 7: { id: 7, [flag]: value, title } } });
  const tap = (operation) => ({ type: operation.REQUEST, payload: { [idName]: 7 } });
  const flagOf = (state) => state[type][7][flag];

  test.each([true, false])('old read cannot undo confirmation %s, fresh read can', (value) => {
    let state = merge(initial(), content(!value));
    const oldRead = read(state);
    const request = tap(value ? add : remove);
    state = entities(state, request);
    state = entities(state, answer(request, (value ? add : remove).SUCCESS));
    expect(state.pendingFlags).toEqual({});
    expect(flagOf(state)).toBe(value);
    state = merge(state, content(!value, 'old response metadata'), oldRead);
    expect(flagOf(state)).toBe(value);
    expect(state[type][7].title).toBe('old response metadata');
    state = merge(state, content(!value), read(state));
    expect(flagOf(state)).toBe(!value);
    state = merge(state, content(value), oldRead);
    expect(flagOf(state)).toBe(!value);
  });

  test('stale read during later optimistic tap cannot poison rollback', () => {
    let state = merge(initial(), content(false));
    const oldRead = read(state);
    const first = tap(add);
    state = entities(state, first);
    state = entities(state, answer(first, add.SUCCESS));
    const second = tap(remove);
    state = entities(state, second);
    state = merge(state, content(false), oldRead);
    expect(flagOf(state)).toBe(false);
    expect(state.pendingFlags[`${type}:7`].saved).toBe(true);
    state = entities(state, answer(second, remove.FAILURE));
    expect(flagOf(state)).toBe(true);
    expect(state.pendingFlags).toEqual({});
  });

  test('accepted latest tap wins; obsolete answer cannot advance revision', () => {
    let state = merge(initial(), content(false));
    const first = tap(add);
    const second = tap(remove);
    state = entities(entities(state, first), second);
    state = entities(state, answer(second, remove.SUCCESS));
    const revision = read(state).revision;
    state = entities(state, answer(first, add.SUCCESS));
    expect(flagOf(state)).toBe(false);
    expect(read(state).revision).toBe(revision);
  });

  test('verified removal failure is a confirmation; plain failure is not', () => {
    let state = merge(initial(), content(true));
    const oldRead = read(state);
    const first = tap(remove);
    state = entities(state, first);
    state = entities(state, answer(first, remove.FAILURE, false));
    state = merge(state, content(true), oldRead);
    expect(flagOf(state)).toBe(false);
    const next = tap(add);
    const revision = read(state).revision;
    state = entities(state, next);
    state = entities(state, answer(next, add.FAILURE));
    expect(flagOf(state)).toBe(false);
    expect(read(state).revision).toBe(revision);
  });

  test('verified absent removal keeps older outstanding add until its own answer', () => {
    let state = merge(initial(), content(false));
    const oldRead = read(state);
    const first = tap(add);
    const second = tap(remove);
    state = entities(entities(state, first), second);
    state = entities(state, answer(second, remove.FAILURE, false));
    expect(state.pendingFlags[`${type}:7`].saved).toBe(false);
    expect(state.pendingFlags[`${type}:7`].requests).toHaveLength(1);
    expect(state.pendingFlags[`${type}:7`].requests[0].request).toBe(first);
    state = merge(state, content(true), oldRead);
    expect(state.pendingFlags[`${type}:7`].saved).toBe(false);
    state = entities(state, answer(first, add.SUCCESS));
    expect(flagOf(state)).toBe(true);
    expect(state.pendingFlags).toEqual({});
    expect(read(state).revision).toBe(2);
  });

  test('old account read is discarded after logout, including metadata', () => {
    let state = merge(initial(), content(false));
    const oldRead = read(state);
    const request = tap(add);
    state = entities(state, request);
    state = entities(state, { type: AUTH_LOGOUT.SUCCESS });
    expect(flagOf(state)).toBe(false);
    expect(merge(state, content(true, 'old account'), oldRead)).toBe(state);
    expect(entities(state, answer(request, add.SUCCESS))).toBe(state);
  });
});

test('profile-only user data and normalized users share a protected flag', () => {
  let state = merge(initial(), {
    userProfiles: { 7: { user: { id: 7, is_followed: false }, profile: {} } },
  });
  const oldRead = read(state);
  const request = { type: FOLLOW_USER.REQUEST, payload: { userId: 7 } };
  state = entities(state, request);
  state = entities(state, answer(request, FOLLOW_USER.SUCCESS));
  state = merge(state, {
    users: { 7: { id: 7, is_followed: false } },
    userProfiles: { 7: { user: { id: 7, is_followed: false }, profile: {} } },
  }, oldRead);
  expect(state.users[7].is_followed).toBe(true);
  expect(state.userProfiles[7].user.is_followed).toBe(true);
  state = merge(state, { users: { 7: { id: 7, name: 'comment author' } } });
  expect(state.users[7].is_followed).toBe(true);
  state = merge(state, { users: { 7: { id: 7, is_followed: false } } });
  expect(state.users[7].is_followed).toBe(false);
  expect(state.userProfiles[7].user.is_followed).toBe(false);
});

test('direct switch discards previous account list response and clears flags', () => {
  const login = (id) => ({ type: AUTH_LOGIN.SUCCESS, payload: { user: { id }, timestamp: 0 } });
  let state = rootReducer(undefined, login(10));
  state = rootReducer(state, {
    type: 'test/SEED',
    payload: { entities: { novels: { 7: { id: 7, is_bookmarked: true } } } },
  });
  const old = getEntityRequestContext(state);
  state = rootReducer(state, login(11));
  expect(state.entities.novels[7].is_bookmarked).toBe(false);
  expect(rootReducer(state, withEntityRequest(old, {
    type: 'test/READ_SUCCESS',
    payload: { entities: { novels: { 7: { id: 7, is_bookmarked: true } } } },
  }))).toBe(state);
});

test('anonymous walkthrough cannot change known signed-in flags', () => {
  let state = merge(initial(), { illusts: { 7: { id: 7, is_bookmarked: true } } });
  state = entities(state, {
    type: WALKTHROUGH_ILLUSTS.SUCCESS,
    payload: { entities: { illusts: { 7: { id: 7, is_bookmarked: false } } } },
  });
  expect(state.illusts[7].is_bookmarked).toBe(true);
});
