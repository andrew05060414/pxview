import { REHYDRATE } from 'redux-persist';
import auth from '../../src/common/reducers/auth';
import {
  loginSuccess,
  logout,
  refreshAccessToken,
  signUp,
  tokenRequest,
} from '../../src/common/actions/auth';

const session = {
  user: { id: 123, name: 'U' },
  access_token: 'at-1',
  refresh_token: 'rt-1',
  expires_in: 3600,
};

const restart = (persisted) =>
  auth(undefined, {
    type: REHYDRATE,
    payload: { auth: JSON.parse(JSON.stringify(persisted)) },
  });

// The login screen covers itself with a spinner that cannot be closed while
// auth.loading is true, and the flag is saved with the rest of the slice.
describe('auth.loading', () => {
  it('is cleared by a logout during a token refresh', () => {
    const loggedIn = auth(undefined, loginSuccess(session));
    const refreshing = auth(loggedIn, refreshAccessToken('rt-1'));
    expect(refreshing.loading).toBe(true);

    const loggedOut = auth(refreshing, logout());
    expect(loggedOut.user).toBeNull();
    expect(loggedOut.loading).toBe(false);
  });

  it.each([
    ['login', tokenRequest('code', 'verifier')],
    ['sign-up', signUp('nickname')],
    ['token refresh', refreshAccessToken('rt-1')],
  ])('does not survive a restart during a %s', (_name, request) => {
    const pending = auth(undefined, request);
    expect(pending.loading).toBe(true);

    expect(restart(pending).loading).toBe(false);
  });
});
