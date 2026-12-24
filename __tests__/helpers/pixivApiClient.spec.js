import PixivApi from '../../src/common/helpers/pixivApiClient';

describe('PixivApi (native fetch client)', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('sends GET requests with Pixiv headers and returns parsed JSON', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ illust: { id: 12345 } }),
    });

    const client = new PixivApi({
      headers: {
        'App-OS-Version': '16',
        'User-Agent': 'PixivAndroidApp/5.0.166 (Android 16; TestDevice)',
      },
    });
    const res = await client.illustDetail(12345);

    expect(res).toEqual({ illust: { id: 12345 } });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://app-api.pixiv.net/v1/illust/detail?illust_id=12345');
    expect(options.method).toBe('GET');
    expect(options.headers['X-Client-Time']).toBeTruthy();
    expect(options.headers['X-Client-Hash']).toMatch(/^[0-9a-f]{32}$/);
    expect(options.headers['App-OS-Version']).toBe('16');
  });

  it('asks the website for a ranking by language without the account', async () => {
    const body = {
      rankingDate: '2026-12-23',
      ranking: [{ novelId: '29960174', rank: 13 }],
    };
    global.fetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ error: false, body }),
    });
    const client = new PixivApi();
    client.restoreSession({ accessToken: 'secret', refreshToken: 'secret' });

    const query = {
      mode: 'male',
      workLang: 'zh-cn',
      page: 2,
      date: '2026-12-23',
    };
    expect(await client.novelRankingByLanguage(query)).toEqual(body);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(
      'https://www.pixiv.net/touch/ajax/ranking/novel?mode=male&work_lang=zh-cn&page=2&date=2026-12-23',
    );
    expect(options.credentials).toBe('omit');
    expect(JSON.stringify(options)).not.toContain('secret');

    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: async () => '<html>challenge</html>',
    });
    await expect(client.novelRankingByLanguage(query)).rejects.toThrow('403');

    // A Wi-Fi login page, and an error that comes with the status 200.
    const answers = ['<html>login</html>', '{"error":true,"body":[]}', ''];
    await answers.reduce(async (previous, text) => {
      await previous;
      global.fetch.mockResolvedValueOnce({ ok: true, text: async () => text });
      await expect(client.novelRankingByLanguage(query)).rejects.toThrow(
        'no ranking',
      );
    }, Promise.resolve());
  });

  it('exchanges OAuth code via form-urlencoded POST and stores auth token', async () => {
    const authPayload = {
      access_token: 'tok-123',
      refresh_token: 'ref-456',
      expires_in: 3600,
    };
    global.fetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ response: authPayload }),
    });

    const client = new PixivApi();
    const res = await client.tokenRequest('auth-code', 'pkce-verifier');

    expect(res).toEqual(authPayload);
    expect(client.authInfo()).toEqual(authPayload);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://oauth.secure.pixiv.net/auth/token');
    expect(options.method).toBe('POST');
    expect(options.headers['Content-Type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(options.body).toContain('code=auth-code');
    expect(options.body).toContain('code_verifier=pkce-verifier');
  });

  it('throws response JSON payload on HTTP error and message on network failure', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      text: async () => JSON.stringify({ errors: { system: { message: 'denied' } } }),
    });

    const client = new PixivApi();
    await expect(client.illustDetail(999)).rejects.toEqual({
      errors: { system: { message: 'denied' } },
    });

    global.fetch.mockRejectedValueOnce(new Error('Network request failed'));
    await expect(client.illustDetail(999)).rejects.toBe('Network request failed');
  });

  it('ignores a token refresh that ends after a logout or a new login', async () => {
    const answers = [];
    global.fetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          answers.push((payload) =>
            resolve({ ok: true, text: async () => JSON.stringify(payload) }),
          );
        }),
    );
    const client = new PixivApi();

    const refresh = client.refreshAccessToken('rt-a');
    client.logout();
    const login = client.tokenRequest('code', 'verifier');
    answers[1]({ response: { access_token: 'at-b' } });
    await login;
    answers[0]({ response: { access_token: 'at-a' } });
    await refresh;

    expect(client.authInfo()).toEqual({ access_token: 'at-b' });

    const lateRefresh = client.refreshAccessToken('rt-b');
    client.logout();
    answers[2]({ response: { access_token: 'at-b2' } });
    await lateRefresh;

    expect(client.authInfo()).toBeNull();
  });

  it('does not repeat a refused request with the token of another account', async () => {
    let refuse;
    global.fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          refuse = () =>
            resolve({ ok: false, status: 400, text: async () => '{"a":1}' });
        }),
    );
    const client = new PixivApi();
    client.restoreSession({ accessToken: 'at-a', refreshToken: 'rt-a' });
    const request = client.illustDetail(1);

    client.logout();
    client.restoreSession({ accessToken: 'at-b', refreshToken: 'rt-b' });
    refuse();

    await expect(request).rejects.toEqual({ a: 1 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  describe('request timeout', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    const outcomeOf = (promise) => {
      const outcome = {};
      promise.then(
        (value) => Object.assign(outcome, { value }),
        (error) => Object.assign(outcome, { error }),
      );
      return outcome;
    };

    it.each([
      ['the server never answers', () => new Promise(() => {})],
      [
        'the body never ends',
        async () => ({ ok: true, text: () => new Promise(() => {}) }),
      ],
    ])('gives up and aborts the request when %s', async (_name, answer) => {
      global.fetch.mockImplementationOnce(answer);

      const outcome = outcomeOf(new PixivApi().refreshAccessToken('rt-1'));
      await jest.advanceTimersByTimeAsync(29000);
      expect(outcome).toEqual({});
      const { signal } = global.fetch.mock.calls[0][1];
      expect(signal.aborted).toBe(false);

      await jest.advanceTimersByTimeAsync(1000);
      // a string, like a failed fetch: callers tell a lost connection from an
      // answer by the server by that type
      expect(typeof outcome.error).toBe('string');
      expect(outcome).toEqual({ error: 'Network request timed out' });
      expect(signal.aborted).toBe(true);
      expect(jest.getTimerCount()).toBe(0);
    });

    describe('when the app was in the background meanwhile', () => {
      // timers stand still there, the clock does not
      const returnAfterAMinute = async () => {
        jest.setSystemTime(Date.now() + 60000);
        await jest.advanceTimersByTimeAsync(30000);
      };

      it('still takes the answer that has arrived', async () => {
        let endBody;
        global.fetch.mockResolvedValueOnce({
          ok: true,
          text: () =>
            new Promise((resolve) => {
              endBody = resolve;
            }),
        });
        const outcome = outcomeOf(new PixivApi().illustDetail(1));
        await returnAfterAMinute();
        expect(outcome).toEqual({});

        endBody('{"a":1}');
        await jest.advanceTimersByTimeAsync(0);
        expect(outcome).toEqual({ value: { a: 1 } });
        expect(jest.getTimerCount()).toBe(0);
      });

      it('gives up soon if there is none', async () => {
        global.fetch.mockImplementationOnce(() => new Promise(() => {}));
        const outcome = outcomeOf(new PixivApi().illustDetail(1));
        await returnAfterAMinute();
        await jest.advanceTimersByTimeAsync(10000);
        expect(outcome).toEqual({ error: 'Network request timed out' });
        expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
        expect(jest.getTimerCount()).toBe(0);
      });
    });

    it('leaves no timer behind once a request has ended', async () => {
      const client = new PixivApi();

      global.fetch.mockResolvedValueOnce({ ok: true, text: async () => '{}' });
      await client.illustDetail(1);
      expect(jest.getTimerCount()).toBe(0);

      global.fetch.mockResolvedValueOnce({ ok: false, text: async () => '{}' });
      await expect(client.illustDetail(1)).rejects.toEqual({});
      expect(jest.getTimerCount()).toBe(0);

      global.fetch.mockRejectedValueOnce(new Error('Network request failed'));
      await expect(client.illustDetail(1)).rejects.toBe(
        'Network request failed',
      );
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
