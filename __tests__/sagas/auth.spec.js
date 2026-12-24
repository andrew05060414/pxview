import { DeviceEventEmitter } from 'react-native';
import { runSaga, stdChannel } from 'redux-saga';
import {
  take,
  call,
  apply,
  put,
  race,
  select,
  cancel,
  fork,
  delay,
} from 'redux-saga/effects';
import { cloneableGenerator, createMockTask } from '@redux-saga/testing-utils';
import { REHYDRATE } from 'redux-persist';
import authReducer from '../../src/common/reducers/auth';
import {
  BACKGROUND,
  FOREGROUND,
} from '../../src/common/store/appStateEnhancer';
import { watchNetworkRestore } from '../../src/common/sagas/networkRestore';
import {
  login,
  loginSuccess,
  loginFailure,
  logout,
  signUpSuccess,
  signUpFailure,
  refreshAccessToken,
  refreshAccessTokenSuccess,
  refreshAccessTokenFailure,
  rehydrateSuccess,
} from '../../src/common/actions/auth';
import { setLanguage } from '../../src/common/actions/i18n';
import { addError } from '../../src/common/actions/error';
import pixiv from '../../src/common/helpers/apiClient';
import i18n from '../../src/common/helpers/i18n';
import {
  watchLoginRequest,
  watchRefreshAccessTokenRequest,
  watchTokenExpiry,
  watchTokenExpiryTask,
  watchLoginRequestTask,
  watchRefreshAccessTokenRequestTask,
  watchSignUpRequest,
  watchRehydrate,
  refreshAccessTokenOnExpiry,
  handleRefreshAccessToken,
  scheduleRefreshAccessToken,
  authorize,
  handleLogout,
  signUp,
} from '../../src/common/sagas/auth';
import { getAuth, getAuthUser, getLang } from '../../src/common/selectors';
import {
  AUTH_LOGIN,
  AUTH_LOGOUT,
  AUTH_REFRESH_ACCESS_TOKEN,
  AUTH_SIGNUP,
} from '../../src/common/constants/actionTypes';

const code = 'code';
const codeVerifier = 'codeVerifier';
const email = 'test@gmail.com';
const password = 'password';
const nickname = 'nickname';
const isProvisionalAccount = false;
const loginOptions = {
  isProvisionalAccount,
  password,
};
const refreshToken = 'refreshToken';
const delayMilisecond = 1000 * 60 * 60;
const tokenRequestAction = {
  payload: {
    code,
    codeVerifier,
  },
};
const refreshTokenRequestAction = {
  payload: {
    refreshToken,
  },
};
const signUpRequestAction = {
  payload: {
    nickname,
  },
};
const mockLoginResponse = {
  user: {
    id: 123,
  },
  access_token: 'access_token',
  refresh_token: 'refresh_token',
  expires_in: new Date('2017-01-01'),
  isProvisionalAccount: false,
};
const mockSignUpResponse = {
  user_account: 'user_account',
  password,
  device_token: 'device_token',
};

const mockAuthUser = {
  id: 123,
  accessToken: 'accessToken',
  refreshToken: 'refreshToken',
  expiresIn: new Date('2017-01-01'),
};

const mockError = {
  errors: {
    system: {
      message: 'some error',
    },
  },
};

Date.now = jest.fn();

test('authorize', () => {
  const generator = authorize(code, codeVerifier);
  expect(generator.next().value).toEqual(
    apply(pixiv, pixiv.tokenRequest, [code, codeVerifier]),
  );
  expect(generator.next(mockLoginResponse).value).toEqual(
    put(loginSuccess(mockLoginResponse, loginOptions)),
  );
  expect(generator.next().done).toBe(true);
});

describe('handleRefreshAccessToken', () => {
  const data = {};
  // data.generator = handleRefreshAccessToken(refreshToken);
  data.generator = cloneableGenerator(handleRefreshAccessToken)(refreshToken);
  test('call refreshAccessToken api', () => {
    expect(data.generator.next().value).toEqual(
      apply(pixiv, pixiv.refreshAccessToken, [refreshToken]),
    );
    data.generator2 = data.generator.clone();
  });

  describe('on request success', () => {
    test('refreshAccessTokenSuccess', () => {
      expect(data.generator.next(mockLoginResponse).value).toEqual(
        select(getAuthUser),
      );
      expect(data.generator.next(mockAuthUser).value).toEqual(
        put(refreshAccessTokenSuccess(mockLoginResponse, loginOptions)),
      );
      expect(data.generator.next().done).toBe(true);
    });
  });

  describe('on request failure', () => {
    test('refreshAccessTokenFailure', () => {
      expect(data.generator2.throw(mockError).value).toEqual(
        select(getAuthUser),
      );
      expect(data.generator2.next(mockAuthUser).value).toEqual(
        put(refreshAccessTokenFailure()),
      );
      expect(data.generator2.next().done).toBe(true);
    });
  });
});

test('scheduleRefreshAccessToken', () => {
  const generator = scheduleRefreshAccessToken(refreshToken, delayMilisecond);
  expect(generator.next().value).toEqual(delay(delayMilisecond));
  expect(generator.next().value).toEqual(put(refreshAccessToken(refreshToken)));
  expect(generator.next().value).toEqual(
    take([
      AUTH_REFRESH_ACCESS_TOKEN.SUCCESS,
      AUTH_REFRESH_ACCESS_TOKEN.FAILURE,
      AUTH_LOGOUT.SUCCESS,
    ]),
  );
  const mockSuccess = { type: AUTH_REFRESH_ACCESS_TOKEN.SUCCESS };
  const result = generator.next(mockSuccess);
  expect(result.value).toEqual(mockSuccess);
  expect(result.done).toBe(true);
});

test('handleLogout', () => {
  const generator = handleLogout();
  expect(generator.next().value).toEqual(apply(pixiv, pixiv.logout));
});

test('watchTokenExpiry', () => {
  const generator = watchTokenExpiry();
  expect(generator.next().value).toEqual(fork(watchTokenExpiryTask));
  const mockTask = createMockTask();
  expect(generator.next(mockTask).value).toEqual(take(AUTH_LOGIN.STOP));
  expect(generator.next().value).toEqual(cancel(mockTask));
});

test('watchLoginRequest', () => {
  const generator = watchLoginRequest();
  expect(generator.next().value).toEqual(fork(watchLoginRequestTask));
  const mockTask = createMockTask();
  expect(generator.next(mockTask).value).toEqual(take(AUTH_LOGIN.STOP));
  expect(generator.next().value).toEqual(cancel(mockTask));
});

describe('watchLoginRequestTask', () => {
  const data = {};
  data.generator = cloneableGenerator(watchLoginRequestTask)();

  test('watchLoginRequestTask should take every login request', () => {
    expect(data.generator.next().value).toEqual(take(AUTH_LOGIN.REQUEST));
    data.generator2 = data.generator.clone();
  });

  describe('on login success', () => {
    test('login success', () => {
      expect(data.generator.next(tokenRequestAction).value).toEqual(
        call(authorize, code, codeVerifier),
      );
      expect(data.generator.next(mockLoginResponse).value).toEqual(
        take(AUTH_LOGOUT.SUCCESS),
      );
      expect(data.generator.next().value).toEqual(take(AUTH_LOGIN.REQUEST));
    });
  });

  describe('on login failure', () => {
    test('login failure', () => {
      expect(data.generator2.throw(mockError).value).toEqual(
        put(loginFailure()),
      );
      const errMessage =
        mockError.errors &&
        mockError.errors.system &&
        mockError.errors.system.message
          ? mockError.errors.system.message
          : '';
      expect(data.generator2.next().value).toEqual(put(addError(errMessage)));
      expect(data.generator2.next().value).toEqual(
        apply(DeviceEventEmitter, DeviceEventEmitter.emit, [
          'showToast',
          i18n.loginError,
        ]),
      );
      expect(data.generator2.next().value).toEqual(take(AUTH_LOGIN.REQUEST));
    });
  });
});

test('watchRefreshAccessTokenRequest', () => {
  const generator = watchRefreshAccessTokenRequest();
  expect(generator.next().value).toEqual(
    fork(watchRefreshAccessTokenRequestTask),
  );
  const mockTask = createMockTask();
  expect(generator.next(mockTask).value).toEqual(take(AUTH_LOGIN.STOP));
  expect(generator.next().value).toEqual(cancel(mockTask));
});

describe('watchRefreshAccessTokenRequestTask', () => {
  const data = {};
  data.generator = cloneableGenerator(watchRefreshAccessTokenRequestTask)();

  test('watchRefreshAccessTokenRequestTask should take every refresh access token request', () => {
    expect(data.generator.next().value).toEqual(
      take(AUTH_REFRESH_ACCESS_TOKEN.REQUEST),
    );

    data.generator2 = data.generator.clone();
  });

  describe('on refresh token success', () => {
    test('refresh token success', () => {
      expect(data.generator.next(refreshTokenRequestAction).value).toEqual(
        select(getAuthUser),
      );
      expect(
        data.generator.next({ id: 123, refreshToken }).value,
      ).toEqual(
        race({
          refresh: call(handleRefreshAccessToken, refreshToken),
          loggedOut: take(AUTH_LOGOUT.SUCCESS),
        }),
      );
      expect(data.generator.next({ refresh: mockLoginResponse }).value).toEqual(
        take(AUTH_REFRESH_ACCESS_TOKEN.REQUEST),
      );
    });
  });

  describe('on refresh token failure', () => {
    test('refresh token failure', () => {
      expect(data.generator2.throw(mockError).value).toEqual(
        put(refreshAccessTokenFailure()),
      );
      const errMessage =
        mockError.errors &&
        mockError.errors.system &&
        mockError.errors.system.message
          ? mockError.errors.system.message
          : '';
      expect(data.generator2.next().value).toEqual(put(addError(errMessage)));
      expect(data.generator2.next().value).toEqual(
        take(AUTH_REFRESH_ACCESS_TOKEN.REQUEST),
      );
    });
  });
});

describe('watchSignUpRequest', () => {
  const data = {};
  data.generator = cloneableGenerator(watchSignUpRequest)();

  test('watchSignUpRequest should take every login request', () => {
    expect(data.generator.next().value).toEqual(take(AUTH_SIGNUP.REQUEST));
    data.generator2 = data.generator.clone();
  });

  describe('on signup success', () => {
    test('signup success', () => {
      expect(data.generator.next(signUpRequestAction).value).toEqual(
        call(signUp, nickname),
      );
      expect(data.generator.next(mockSignUpResponse).value).toEqual(
        put(
          login(
            mockSignUpResponse.user_account,
            mockSignUpResponse.password,
            true,
          ),
        ),
      );
    });
  });

  describe('on signup failure', () => {
    test('signup failure', () => {
      expect(data.generator2.throw(mockError).value).toEqual(
        put(signUpFailure()),
      );
      const errMessage =
        mockError.errors &&
        mockError.errors.system &&
        mockError.errors.system.message
          ? mockError.errors.system.message
          : '';
      expect(data.generator2.next().value).toEqual(put(addError(errMessage)));
    });
  });
});

test('signUp', () => {
  const generator = signUp(nickname);
  expect(generator.next().value).toEqual(
    apply(pixiv, pixiv.createProvisionalAccount, [nickname]),
  );
  expect(generator.next(mockSignUpResponse).value).toEqual(
    put(signUpSuccess(mockSignUpResponse)),
  );
  expect(generator.next().done).toBe(true);
});

describe('watchRehydrate', () => {
  const generator = watchRehydrate();
  test('watchRehydrate should take every rehydrate request', () => {
    expect(generator.next().value).toEqual(take(REHYDRATE));
    expect(generator.next().value).toEqual(select(getAuthUser));
  });

  describe('refresh access token if user is logged in', () => {
    test('request refresh access token', () => {
      expect(generator.next(mockAuthUser).value).toEqual(select(getAuth));
      expect(generator.next({ user: mockAuthUser }).value).toEqual(
        put(refreshAccessToken(mockAuthUser.refreshToken)),
      );
    });
    test('request refresh access token success', () => {
      expect(generator.next().value).toEqual(
        race({
          settled: take([
            AUTH_REFRESH_ACCESS_TOKEN.SUCCESS,
            AUTH_REFRESH_ACCESS_TOKEN.FAILURE,
            AUTH_LOGOUT.SUCCESS,
          ]),
          timeout: delay(10000),
        }),
      );
    });
  });
  test('set language current language to redux store', () => {
    const lang = 'en';
    expect(generator.next().value).toEqual(select(getLang));
    expect(generator.next(lang).value).toEqual(put(setLanguage(lang)));
  });
  test('dispatch rehydrate success action after rehydrate work done', () => {
    expect(generator.next().value).toEqual(put(rehydrateSuccess()));
  });
});

describe('cold-start refresh failure & invalid_grant handling', () => {
  test('offline cold-start refresh failure dispatches failure once, emits zero ERROR_ADD, keeps user, and sets needsTokenRefresh', async () => {
    let authState = authReducer(undefined, {
      type: REHYDRATE,
      payload: {
        auth: {
          user: { id: 123, refreshToken: 'rt-offline' },
        },
      },
    });
    const dispatched = [];
    pixiv.refreshAccessToken = jest.fn(() =>
      Promise.reject(new Error('Network request failed')),
    );
    const channel = stdChannel();

    const task = runSaga(
      {
        channel,
        dispatch: (action) => {
          dispatched.push(action);
          authState = authReducer(authState, action);
          channel.put(action);
        },
        getState: () => ({ auth: authState }),
      },
      watchRefreshAccessTokenRequestTask,
    );

    channel.put(refreshAccessToken('rt-offline'));
    await new Promise((r) => setTimeout(r, 10));
    task.cancel();

    const failures = dispatched.filter(
      (a) => a.type === AUTH_REFRESH_ACCESS_TOKEN.FAILURE,
    );
    const errors = dispatched.filter((a) => a.type === 'PIXIV/ERROR_ADD');
    const logouts = dispatched.filter((a) => a.type === AUTH_LOGOUT.SUCCESS);

    expect(failures).toHaveLength(1);
    expect(errors).toHaveLength(0);
    expect(logouts).toHaveLength(0);
    expect(authState.user).toEqual({ id: 123, refreshToken: 'rt-offline' });
    expect(authState.needsTokenRefresh).toBe(true);
  });

  test('reconnects after offline failure, re-authenticates first, reloads lists, and stops retrying after logout', async () => {
    const state = {
      auth: authReducer(undefined, {
        type: REHYDRATE,
        payload: {
          auth: {
            user: { id: 123, refreshToken: 'rt-offline' },
          },
        },
      }),
      recommendedIllusts: { error: true },
    };
    const dispatched = [];
    pixiv.refreshAccessToken = jest
      .fn()
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce({
        user: { id: 123, name: 'U' },
        access_token: 'new-at',
        refresh_token: 'new-rt',
        expires_in: 3600,
      });

    const channel = stdChannel();
    const io = {
      channel,
      dispatch: (action) => {
        dispatched.push(action);
        state.auth = authReducer(state.auth, action);
        channel.put(action);
      },
      getState: () => state,
    };
    const authTask = runSaga(io, watchRefreshAccessTokenRequestTask);
    const netTask = runSaga(io, watchNetworkRestore);

    channel.put({
      type: '@@network-connectivity/CONNECTION_CHANGE',
      payload: false,
    });
    channel.put(refreshAccessToken('rt-offline'));
    await new Promise((r) => setTimeout(r, 10));
    expect(state.auth.needsTokenRefresh).toBe(true);

    channel.put({
      type: '@@network-connectivity/CONNECTION_CHANGE',
      payload: true,
    });
    await new Promise((r) => setTimeout(r, 10));

    const actionTypes = dispatched.map((a) => a.type);
    const refreshSuccessIdx = actionTypes.indexOf(
      AUTH_REFRESH_ACCESS_TOKEN.SUCCESS,
    );
    const recommendIdx = actionTypes.indexOf('PIXIV/RECOMMENDED_ILLUSTS_REQUEST');
    expect(refreshSuccessIdx).toBeGreaterThan(-1);
    expect(recommendIdx).toBeGreaterThan(refreshSuccessIdx);
    expect(state.auth.needsTokenRefresh).toBe(false);

    // Explicit logout prevents any retry on subsequent reconnect
    pixiv.refreshAccessToken.mockClear();
    dispatched.length = 0;
    io.dispatch(logout());
    channel.put({
      type: '@@network-connectivity/CONNECTION_CHANGE',
      payload: false,
    });
    channel.put({
      type: '@@network-connectivity/CONNECTION_CHANGE',
      payload: true,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(pixiv.refreshAccessToken).not.toHaveBeenCalled();

    authTask.cancel();
    netTask.cancel();
  });

  test('invalid_grant refresh failure notifies user to re-login and logs out', async () => {
    const emitSpy = jest.spyOn(DeviceEventEmitter, 'emit');
    let authState = authReducer(undefined, {
      type: REHYDRATE,
      payload: {
        auth: {
          user: { id: 123, refreshToken: 'rt-revoked' },
        },
      },
    });
    const dispatched = [];
    pixiv.refreshAccessToken = jest.fn(() =>
      Promise.reject({ error: 'invalid_grant' }),
    );
    const channel = stdChannel();

    const task = runSaga(
      {
        channel,
        dispatch: (action) => {
          dispatched.push(action);
          authState = authReducer(authState, action);
          channel.put(action);
        },
        getState: () => ({ auth: authState }),
      },
      watchRefreshAccessTokenRequestTask,
    );

    channel.put(refreshAccessToken('rt-revoked'));
    await new Promise((r) => setTimeout(r, 10));
    task.cancel();

    expect(
      dispatched.filter((a) => a.type === AUTH_REFRESH_ACCESS_TOKEN.FAILURE),
    ).toHaveLength(1);
    expect(dispatched.filter((a) => a.type === AUTH_LOGOUT.SUCCESS)).toHaveLength(1);
    expect(authState.user).toBeNull();
    expect(authState.needsTokenRefresh).toBe(false);
    expect(emitSpy).toHaveBeenCalledWith(
      'showToast',
      expect.any(String),
    );
    emitSpy.mockRestore();
  });

  test('fresh login -> offline expiry failure -> reconnect issues exactly one token request and preserves recovered session', async () => {
    const state = {
      auth: authReducer(undefined, { type: 'INIT' }),
      recommendedIllusts: { error: true },
    };
    const dispatched = [];
    pixiv.tokenRequest = jest.fn().mockResolvedValue({
      user: { id: 123, name: 'U' },
      access_token: 'at-1',
      refresh_token: 'rt-1',
      expires_in: 300,
    });
    pixiv.logout = jest.fn();
    pixiv.refreshAccessToken = jest
      .fn()
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce({
        user: { id: 123, name: 'U' },
        access_token: 'at-2',
        refresh_token: 'rt-2',
        expires_in: 3600,
      });

    const channel = stdChannel();
    const io = {
      channel,
      dispatch: (action) => {
        dispatched.push(action);
        state.auth = authReducer(state.auth, action);
        channel.put(action);
      },
      getState: () => state,
    };

    const loginTask = runSaga(io, watchLoginRequestTask);
    const refreshTask = runSaga(io, watchRefreshAccessTokenRequestTask);
    const expiryTask = runSaga(io, watchTokenExpiryTask);
    const netTask = runSaga(io, watchNetworkRestore);

    channel.put({
      type: AUTH_LOGIN.REQUEST,
      payload: { code: 'c', codeVerifier: 'v' },
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(pixiv.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(state.auth.needsTokenRefresh).toBe(true);
    expect(state.auth.user?.refreshToken).toBe('rt-1');

    channel.put({
      type: '@@network-connectivity/CONNECTION_CHANGE',
      payload: false,
    });
    channel.put({
      type: '@@network-connectivity/CONNECTION_CHANGE',
      payload: true,
    });
    await new Promise((r) => setTimeout(r, 30));

    expect(pixiv.refreshAccessToken).toHaveBeenCalledTimes(2);
    expect(pixiv.refreshAccessToken).toHaveBeenLastCalledWith('rt-1');
    expect(dispatched.filter((a) => a.type === AUTH_LOGOUT.SUCCESS)).toHaveLength(
      0,
    );
    expect(state.auth.user?.refreshToken).toBe('rt-2');
    expect(state.auth.needsTokenRefresh).toBe(false);

    // A stale duplicate refresh request carrying 'rt-1' must be dropped safely
    channel.put(refreshAccessToken('rt-1'));
    await new Promise((r) => setTimeout(r, 20));
    expect(pixiv.refreshAccessToken).toHaveBeenCalledTimes(2);

    loginTask.cancel();
    refreshTask.cancel();
    expiryTask.cancel();
    netTask.cancel();
  });

  test('scheduled expiry failure while staying online retries automatically after backoff delay', async () => {
    jest.useFakeTimers();
    const state = {
      auth: authReducer(undefined, { type: 'INIT' }),
    };
    pixiv.refreshAccessToken = jest
      .fn()
      .mockRejectedValueOnce(new Error('502 Bad Gateway'))
      .mockResolvedValueOnce({
        user: { id: 123, name: 'U' },
        access_token: 'at-recovered',
        refresh_token: 'rt-recovered',
        expires_in: 3600,
      });

    const channel = stdChannel();
    const io = {
      channel,
      dispatch: (action) => {
        state.auth = authReducer(state.auth, action);
        channel.put(action);
      },
      getState: () => state,
    };

    const refreshTask = runSaga(io, watchRefreshAccessTokenRequestTask);
    const expiryTask = runSaga(io, watchTokenExpiryTask);

    io.dispatch(
      loginSuccess({
        user: { id: 123, name: 'U' },
        access_token: 'at-1',
        refresh_token: 'rt-1',
        expires_in: 300,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(pixiv.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(state.auth.needsTokenRefresh).toBe(true);

    jest.advanceTimersByTime(30000);
    await Promise.resolve();
    await Promise.resolve();

    expect(pixiv.refreshAccessToken).toHaveBeenCalledTimes(2);
    expect(state.auth.user?.refreshToken).toBe('rt-recovered');
    expect(state.auth.needsTokenRefresh).toBe(false);

    refreshTask.cancel();
    expiryTask.cancel();
    jest.useRealTimers();
  });

  test('in-flight refresh completing after logout does not resurrect the logged-out session', async () => {
    const state = {
      auth: authReducer(undefined, {
        type: REHYDRATE,
        payload: { auth: { user: { id: 123, refreshToken: 'rt-old' } } },
      }),
    };
    const dispatched = [];
    let resolveRefresh;
    pixiv.refreshAccessToken = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    const channel = stdChannel();
    const io = {
      channel,
      dispatch: (action) => {
        dispatched.push(action);
        state.auth = authReducer(state.auth, action);
        channel.put(action);
      },
      getState: () => state,
    };

    const directTask = runSaga(io, handleRefreshAccessToken, 'rt-old');
    await Promise.resolve();
    expect(pixiv.refreshAccessToken).toHaveBeenCalledTimes(1);

    // User logs out while refresh HTTP request is in flight
    io.dispatch(logout());
    expect(state.auth.user).toBeNull();

    // Late network response arrives after logout
    resolveRefresh({
      user: { id: 123, name: 'U' },
      access_token: 'at-resurrected',
      refresh_token: 'rt-new',
      expires_in: 3600,
    });
    await directTask.toPromise();

    expect(
      dispatched.filter((a) => a.type === AUTH_REFRESH_ACCESS_TOKEN.SUCCESS),
    ).toHaveLength(0);
    expect(state.auth.user).toBeNull();
  });

  test('in-flight old refresh failing with invalid_grant after logout and relogin does not log out new account', async () => {
    const state = {
      auth: authReducer(undefined, {
        type: REHYDRATE,
        payload: { auth: { user: { id: 123, refreshToken: 'rt-user-a' } } },
      }),
    };
    const dispatched = [];
    let rejectRefresh;
    pixiv.refreshAccessToken = jest.fn(
      () =>
        new Promise((_resolve, reject) => {
          rejectRefresh = reject;
        }),
    );

    const channel = stdChannel();
    const io = {
      channel,
      dispatch: (action) => {
        dispatched.push(action);
        state.auth = authReducer(state.auth, action);
        channel.put(action);
      },
      getState: () => state,
    };

    const directTask = runSaga(io, handleRefreshAccessToken, 'rt-user-a');
    await Promise.resolve();

    // User A logs out, User B logs in while User A's refresh fails late with invalid_grant
    io.dispatch(logout());
    io.dispatch(
      loginSuccess({
        user: { id: 456, name: 'UserB' },
        access_token: 'at-b',
        refresh_token: 'rt-user-b',
        expires_in: 3600,
      }),
    );
    dispatched.length = 0;

    rejectRefresh({ error: 'invalid_grant' });
    await directTask.toPromise();

    expect(dispatched.filter((a) => a.type === AUTH_LOGOUT.SUCCESS)).toHaveLength(
      0,
    );
    expect(
      dispatched.filter((a) => a.type === AUTH_REFRESH_ACCESS_TOKEN.FAILURE),
    ).toHaveLength(0);
    expect(state.auth.user?.id).toBe(456);
    expect(state.auth.user?.refreshToken).toBe('rt-user-b');
  });
});

describe('cold start of a logged-in user', () => {
  const now = new Date('2026-06-01T12:00:00Z').getTime();
  const MINUTE = 60 * 1000;
  const originalFetch = global.fetch;
  let state;
  let dispatched;
  let io;
  let tasks;
  let tokenAnswers;
  let apiRequests;

  const answer = (status, body) => ({
    ok: status < 400,
    status,
    text: async () => JSON.stringify(body),
  });
  const newToken = (n) => ({
    response: {
      user: { id: '123', name: 'U' },
      access_token: `at-${n}`,
      refresh_token: `rt-${n}`,
      expires_in: 3600,
    },
  });
  const flush = () => jest.advanceTimersByTimeAsync(0);
  const count = (type) => dispatched.filter((a) => a.type === type).length;

  // The real reducer, sagas and API client; only fetch is replaced.
  const launch = async (savedAuth) => {
    const user = {
      id: 123,
      accessToken: 'at-saved',
      refreshToken: 'rt-saved',
      expiresIn: 3600,
    };
    io.dispatch({
      type: REHYDRATE,
      payload: { auth: { user, timestamp: now, ...savedAuth } },
    });
    await flush();
  };

  beforeEach(() => {
    jest.useFakeTimers({ now });
    // earlier tests put mocks on the shared client
    ['refreshAccessToken', 'tokenRequest', 'logout'].forEach((method) => {
      delete pixiv[method];
    });
    pixiv.logout();
    tokenAnswers = [];
    apiRequests = [];
    global.fetch = jest.fn((url, { headers }) => {
      if (url === 'https://oauth.secure.pixiv.net/auth/token') {
        return new Promise((resolve, reject) => {
          tokenAnswers.push({ resolve, reject });
        });
      }
      apiRequests.push(headers.Authorization);
      return Promise.resolve(
        headers.Authorization === 'Bearer at-1'
          ? answer(200, { illust: { id: 1 } })
          : answer(400, { error: { message: 'OAuth: invalid_grant' } }),
      );
    });

    state = {
      auth: authReducer(undefined, { type: 'INIT' }),
      i18n: { lang: 'en' },
    };
    dispatched = [];
    const channel = stdChannel();
    io = {
      channel,
      dispatch: (action) => {
        dispatched.push(action);
        state.auth = authReducer(state.auth, action);
        channel.put(action);
      },
      getState: () => state,
    };
    tasks = [
      watchRehydrate,
      watchRefreshAccessTokenRequest,
      watchTokenExpiry,
      watchNetworkRestore,
    ].map((saga) => runSaga(io, saga));
  });

  afterEach(() => {
    tasks.forEach((task) => task.cancel());
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  test('opens at once with a valid saved token and refreshes it in the background', async () => {
    await launch({ timestamp: now - 30 * MINUTE });

    expect(state.auth.rehydrated).toBe(true);
    expect(pixiv.authInfo()).toEqual({
      access_token: 'at-saved',
      refresh_token: 'rt-saved',
    });
    expect(tokenAnswers).toHaveLength(1);

    tokenAnswers[0].resolve(answer(200, newToken(1)));
    await flush();
    expect(pixiv.authInfo().access_token).toBe('at-1');
    expect(state.auth.user.accessToken).toBe('at-1');

    // and the next refresh is scheduled from the new token
    await jest.advanceTimersByTimeAsync(54 * MINUTE);
    expect(tokenAnswers).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(MINUTE);
    expect(tokenAnswers).toHaveLength(2);
  });

  test('a request refused with the saved token is repeated with the new one', async () => {
    await launch({ timestamp: now - 30 * MINUTE });

    const detail = pixiv.illustDetail(1);
    await flush();
    expect(apiRequests).toEqual(['Bearer at-saved']);

    tokenAnswers[0].resolve(answer(200, newToken(1)));
    await expect(detail).resolves.toEqual({ illust: { id: 1 } });
    expect(apiRequests).toEqual(['Bearer at-saved', 'Bearer at-1']);
  });

  test('a session revoked on the server ends in one logout', async () => {
    await launch({ timestamp: now - 30 * MINUTE });

    const detail = pixiv.illustDetail(1);
    detail.catch(() => {});
    tokenAnswers[0].resolve(answer(400, { error: 'invalid_grant' }));

    await expect(detail).rejects.toEqual({
      error: { message: 'OAuth: invalid_grant' },
    });
    expect(apiRequests).toHaveLength(1);
    expect(count(AUTH_LOGOUT.SUCCESS)).toBe(1);
    expect(state.auth.user).toBeNull();
    expect(state.auth.loading).toBe(false);
    expect(pixiv.authInfo()).toBeNull();
  });

  test('a revoked session names its user, whose synced library is kept', async () => {
    await launch({ timestamp: now - 30 * MINUTE });
    tokenAnswers[0].resolve(answer(400, { error: 'invalid_grant' }));
    await flush();

    const logout = dispatched.find(
      ({ type }) => type === AUTH_LOGOUT.SUCCESS,
    );
    expect(String(logout.payload.expiredUserId)).toBe('123');
  });

  test('keeps the saved token when a Wi-Fi login page answers the refresh', async () => {
    await launch({ timestamp: now - 30 * MINUTE });

    tokenAnswers[0].resolve({ ok: true, text: async () => '<html></html>' });
    await flush();

    expect(count(AUTH_REFRESH_ACCESS_TOKEN.FAILURE)).toBe(1);
    expect(pixiv.authInfo().access_token).toBe('at-saved');
    expect(state.auth.user.accessToken).toBe('at-saved');
  });

  test.each([
    ['has expired', { timestamp: now - 61 * MINUTE }],
    ['is about to expire', { timestamp: now - 56 * MINUTE }],
    ['is from the future because the clock was set back', { timestamp: now + MINUTE }],
    ['has no date', { timestamp: undefined }],
    ['has no lifetime', { user: { id: 123, accessToken: 'at-saved', refreshToken: 'rt-saved' } }],
    ['is missing', { user: { id: 123, refreshToken: 'rt-saved', expiresIn: 3600 } }],
  ])('waits for the refresh when the saved token %s', async (_name, savedAuth) => {
    await launch(savedAuth);

    expect(state.auth.rehydrated).toBe(false);
    expect(pixiv.authInfo()).toBeNull();

    tokenAnswers[0].resolve(answer(200, newToken(1)));
    await flush();
    expect(state.auth.rehydrated).toBe(true);
    expect(pixiv.authInfo().access_token).toBe('at-1');
  });

  test('opens after 10 seconds when the refresh gets no answer', async () => {
    await launch({ timestamp: now - 61 * MINUTE });

    await jest.advanceTimersByTimeAsync(9000);
    expect(state.auth.rehydrated).toBe(false);
    await jest.advanceTimersByTimeAsync(1000);
    expect(state.auth.rehydrated).toBe(true);

    // the refresh was not given up: what the screens ask for now waits for it
    const detail = pixiv.illustDetail(1);
    await flush();
    expect(tokenAnswers).toHaveLength(1);
    tokenAnswers[0].resolve(answer(200, newToken(1)));
    await expect(detail).resolves.toEqual({ illust: { id: 1 } });
    expect(apiRequests).toEqual([undefined, 'Bearer at-1']);
    expect(state.auth.user.accessToken).toBe('at-1');
  });

  const connectionChange = (payload) =>
    io.dispatch({
      type: '@@network-connectivity/CONNECTION_CHANGE',
      payload,
    });

  test('retries a failed first refresh with growing pauses while online', async () => {
    await launch({ timestamp: now - 61 * MINUTE });
    tokenAnswers[0].resolve(answer(502, {}));
    await flush();
    expect(state.auth.rehydrated).toBe(true);

    const pauses = [30, 60, 120, 240, 300, 300];
    for (let i = 0; i < pauses.length; i += 1) {
      await jest.advanceTimersByTimeAsync(pauses[i] * 1000 - 1);
      expect(tokenAnswers).toHaveLength(i + 1);
      await jest.advanceTimersByTimeAsync(1);
      expect(tokenAnswers).toHaveLength(i + 2);
      if (i < pauses.length - 1) {
        tokenAnswers[i + 1].resolve(answer(502, {}));
        await flush();
      }
    }

    tokenAnswers[6].resolve(answer(200, newToken(1)));
    await flush();
    await expect(pixiv.illustDetail(1)).resolves.toEqual({ illust: { id: 1 } });

    // back to the normal schedule: one refresh 5 min before expiry
    await jest.advanceTimersByTimeAsync(55 * MINUTE - 1);
    expect(tokenAnswers).toHaveLength(7);
    await jest.advanceTimersByTimeAsync(1);
    expect(tokenAnswers).toHaveLength(8);
  });

  test('a reconnect during a retry does not start a second refresh', async () => {
    await launch({ timestamp: now - 61 * MINUTE });
    tokenAnswers[0].reject(new Error('Network request failed'));
    await flush();

    await jest.advanceTimersByTimeAsync(20 * 1000);
    connectionChange(false);
    connectionChange(true);
    await flush();
    expect(tokenAnswers).toHaveLength(2);

    // the retry falls due while the refresh of the reconnect is pending
    await jest.advanceTimersByTimeAsync(15 * 1000);
    connectionChange(false);
    connectionChange(true);
    await flush();
    expect(tokenAnswers).toHaveLength(2);

    tokenAnswers[1].resolve(answer(200, newToken(1)));
    await jest.advanceTimersByTimeAsync(54 * MINUTE);
    expect(tokenAnswers).toHaveLength(2);
    expect(state.auth.needsTokenRefresh).toBe(false);
  });

  test('a logout ends the retries', async () => {
    await launch({ timestamp: now - 61 * MINUTE });
    tokenAnswers[0].resolve(answer(502, {}));
    await flush();

    io.dispatch(logout());
    await jest.advanceTimersByTimeAsync(60 * MINUTE);
    expect(tokenAnswers).toHaveLength(1);
  });

  test('refreshes at once on return to the app when the clock was set back', async () => {
    await launch({ timestamp: now - 61 * MINUTE });
    tokenAnswers[0].resolve(answer(502, {}));
    await flush();

    io.dispatch({ type: BACKGROUND });
    jest.setSystemTime(now - 24 * 60 * MINUTE);
    io.dispatch({ type: FOREGROUND });
    await flush();
    expect(tokenAnswers).toHaveLength(2);
  });
});
