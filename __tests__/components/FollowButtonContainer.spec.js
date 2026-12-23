import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import { Provider } from 'react-redux';
import createSagaMiddleware from 'redux-saga';
import { all } from 'redux-saga/effects';
import FollowButtonContainer from '../../src/containers/FollowButtonContainer';
import pixiv from '../../src/common/helpers/apiClient';
import entities from '../../src/common/reducers/entities';
import { fetchUserDetailSuccess } from '../../src/common/actions/userDetail';
import {
  watchFollowUser,
  watchUnfollowUser,
} from '../../src/common/sagas/followUser';

jest.mock('../../src/components/FollowButton', () => 'FollowButton');

const profile = (isFollowed) =>
  fetchUserDetailSuccess(
    {
      userProfiles: {
        7: { id: 7, user: { id: 7, is_followed: isFollowed }, profile: {} },
      },
    },
    7,
    7,
  );

describe('follow button of a user only known from the profile', () => {
  let store;
  let task;
  let tree;
  let answer;

  const setup = (isFollowed) => {
    const sagaMiddleware = createSagaMiddleware();
    store = createStore(
      combineReducers({ entities }),
      applyMiddleware(sagaMiddleware),
    );
    task = sagaMiddleware.run(function* root() {
      yield all([watchFollowUser(), watchUnfollowUser()]);
    });
    store.dispatch(profile(isFollowed));
    act(() => {
      tree = renderer.create(
        <Provider store={store}>
          <FollowButtonContainer userId={7} />
        </Provider>,
      );
    });
  };
  const getButton = () => tree.root.findByType('FollowButton').props;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    ['followUser', 'unfollowUser'].forEach((method) => {
      jest.spyOn(pixiv, method).mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            answer = { resolve, reject };
          }),
      );
    });
  });

  afterEach(() => {
    act(() => tree.unmount());
    task.cancel();
    jest.restoreAllMocks();
  });

  test.each([
    ['followUser', false],
    ['unfollowUser', true],
  ])('%s changes the shown state at once', async (method, isFollowed) => {
    setup(isFollowed);
    expect(getButton().isFollow).toBe(isFollowed);

    act(() => getButton().onPress());
    expect(getButton().isFollow).toBe(!isFollowed);
    await act(async () => answer.resolve({}));
    expect(pixiv[method]).toHaveBeenCalledTimes(1);
    expect(getButton().isFollow).toBe(!isFollowed);
  });

  test('a failed follow is taken back', async () => {
    setup(false);
    act(() => getButton().onPress());
    await act(async () => answer.reject('offline'));

    expect(getButton().isFollow).toBe(false);
  });

  test('a failed follow keeps a newer value of the profile', async () => {
    setup(false);
    act(() => getButton().onPress());
    act(() => {
      store.dispatch(profile(true));
    });
    await act(async () => answer.reject('offline'));

    expect(getButton().isFollow).toBe(true);
  });

  test('a second tap waits for the answer to the first one', async () => {
    setup(false);
    act(() => getButton().onPress());
    act(() => getButton().onPress());
    expect(pixiv.unfollowUser).not.toHaveBeenCalled();
    await act(async () => answer.resolve({}));
    expect(getButton().isFollow).toBe(true);
    act(() => getButton().onPress());
    expect(pixiv.unfollowUser).toHaveBeenCalledTimes(1);
  });

  test('a comment of the user does not make them look unfollowed', () => {
    setup(true);
    act(() => {
      store.dispatch({
        type: 'COMMENTS',
        payload: { entities: { users: { 7: { id: 7, name: 'Artist' } } } },
      });
    });
    expect(getButton().isFollow).toBe(true);
    expect(store.getState().entities.users[7]?.is_followed ?? true).toBe(true);
  });

  test('a follow also reaches a user entity loaded meanwhile', async () => {
    setup(false);
    act(() => getButton().onPress());
    act(() => {
      store.dispatch({
        type: 'LOADED',
        payload: { entities: { users: { 7: { id: 7, is_followed: false } } } },
      });
    });
    await act(async () => answer.resolve({}));

    expect(getButton().isFollow).toBe(true);
  });
});
