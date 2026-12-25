/* eslint strict:0 */

'use strict';

const qs = require('qs');
const md5 = require('blueimp-md5');
const moment = require('moment');

const BASE_URL = 'https://app-api.pixiv.net';
const CLIENT_ID = 'MOBrBDS8blbauoSck0ZfDbtuzpyT';
const CLIENT_SECRET = 'lsACyCD94FhDUtGTXi3QzcFE2uU1hqtDaKeqrdwj';
const HASH_SECRET =
  '28c1fdd170a5204386cb1313c7077b34f83e4aaf4aa829ce78c231e05b0bae2c';

// fetch has no timeout of its own: on Android a request that gets no answer
// stays pending forever.
const REQUEST_TIMEOUT_MS = 30 * 1000;
// The limit counts until the last byte, and a novel comes in one piece.
const NOVEL_TIMEOUT_MS = 120 * 1000;
// Android runs no timers while the app is in the background, and fetch needs
// one to hand over its answer. After a longer break the time is therefore up
// before an answer that has long arrived could be read, so wait a bit more.
const TIMEOUT_AFTER_BREAK_MS = 10 * 1000;

async function fetchText(url, fetchOptions, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    const giveUp = () => {
      reject(new Error('Network request timed out'));
      controller.abort();
    };
    const dueAt = Date.now() + timeoutMs;
    timer = setTimeout(() => {
      if (Date.now() - dueAt > 1000) {
        timer = setTimeout(giveUp, TIMEOUT_AFTER_BREAK_MS);
      } else {
        giveUp();
      }
    }, timeoutMs);
  });
  const request = async () => {
    const response = await fetch(
      url,
      Object.assign({ signal: controller.signal }, fetchOptions),
    );
    return { response, text: await response.text() };
  };
  try {
    return await Promise.race([request(), timeout]);
  } catch (err) {
    throw (err && err.message) || String(err);
  } finally {
    clearTimeout(timer);
  }
}

async function requestJson(url, options = {}) {
  const finalUrl = /^https?:\/\//i.test(url) ? url : BASE_URL + url;
  const method = (options.method || 'GET').toUpperCase();
  const fetchOptions = {
    method,
    headers: options.headers || {},
  };
  if (options.credentials) {
    fetchOptions.credentials = options.credentials;
  }
  if (options.data !== undefined && method !== 'GET' && method !== 'HEAD') {
    fetchOptions.body = options.data;
  }
  const { response, text } = await fetchText(
    finalUrl,
    fetchOptions,
    options.timeoutMs,
  );
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch (_e) {
    parsed = text;
  }
  if (!response.ok) {
    options.failedStatus = response.status;
    throw parsed;
  }
  return parsed;
}

function callApi(url, options) {
  return requestJson(url, options);
}

class PixivApi {
  constructor(options) {
    // counts logins and logouts, to recognise answers for an earlier session
    this.session = 0;
    this.headers = {
      'App-OS': 'android',
      'Accept-Language': 'en-us',
      'App-OS-Version': '9.0',
      'App-Version': '5.0.234',
      'User-Agent': 'PixivAndroidApp/5.0.234  (Android 9.0; Pixel 3)',
    };
    if (options && options.headers) {
      this.headers = Object.assign({}, this.headers, options.headers);
    }
  }

  getDefaultHeaders() {
    const datetime = moment().format();
    return Object.assign({}, this.headers, {
      'X-Client-Time': datetime,
      'X-Client-Hash': md5(`${datetime}${HASH_SECRET}`),
    });
  }

  login(username, password, rememberPassword) {
    if (!username) {
      return Promise.reject(new Error('username required'));
    }
    if (!password) {
      return Promise.reject(new Error('password required'));
    }
    const data = qs.stringify({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      get_secure_url: true,
      include_policy: true,
      grant_type: 'password',
      username,
      password,
    });
    const options = {
      method: 'POST',
      headers: Object.assign(this.getDefaultHeaders(), {
        'Content-Type': 'application/x-www-form-urlencoded',
      }),
      data,
    };
    return requestJson('https://oauth.secure.pixiv.net/auth/token', options).then(
      data => {
        this.startSession(data.response);
        // eslint-disable-next-line no-unneeded-ternary
        this.rememberPassword = rememberPassword === false ? false : true;
        if (rememberPassword) {
          this.username = username;
          this.password = password;
        }
        return data.response;
      },
    );
  }

  tokenRequest(code, codeVerifier) {
    const data = qs.stringify({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code,
      code_verifier: codeVerifier,
      redirect_uri: `${BASE_URL}/web/v1/users/auth/pixiv/callback`,
      grant_type: 'authorization_code',
      include_policy: true,
    });
    const options = {
      method: 'POST',
      headers: Object.assign(this.getDefaultHeaders(), {
        'Content-Type': 'application/x-www-form-urlencoded',
      }),
      data,
    };
    return requestJson('https://oauth.secure.pixiv.net/auth/token', options).then(
      data => {
        this.startSession(data.response);
        return data.response;
      },
    );
  }

  startSession(auth) {
    this.session += 1;
    this.auth = auth;
    this.refreshing = null;
  }

  // Use the token saved by an earlier run until it is refreshed.
  restoreSession({ accessToken, refreshToken }) {
    this.startSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
  }

  logout() {
    this.startSession(null);
    this.username = null;
    this.password = null;
    delete this.headers.Authorization;
    return Promise.resolve();
  }

  authInfo() {
    return this.auth;
  }

  refreshAccessToken(refreshToken) {
    if ((!this.auth || !this.auth.refresh_token) && !refreshToken) {
      return Promise.reject(new Error('refresh_token required'));
    }
    const data = qs.stringify({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      get_secure_url: true,
      include_policy: true,
      grant_type: 'refresh_token',
      refresh_token: refreshToken || this.auth.refresh_token,
    });
    const options = {
      method: 'POST',
      headers: Object.assign(this.getDefaultHeaders(), {
        'Content-Type': 'application/x-www-form-urlencoded',
      }),
      data,
    };
    const { session } = this;
    const refreshing = requestJson(
      'https://oauth.secure.pixiv.net/auth/token',
      options,
    ).then(data => {
      // without a token this is not Pixiv's answer but e.g. a Wi-Fi login page
      if (this.session === session && data.response) {
        this.auth = data.response;
      }
      return data.response;
    });
    this.refreshing = refreshing;
    const done = () => {
      if (this.refreshing === refreshing) {
        this.refreshing = null;
      }
    };
    refreshing.then(done, done);
    return refreshing;
  }

  // eslint-disable-next-line class-methods-use-this
  createProvisionalAccount(nickname) {
    if (!nickname) {
      return Promise.reject(new Error('nickname required'));
    }
    const data = qs.stringify({
      ref: 'pixiv_ios_app_provisional_account',
      user_name: nickname,
    });

    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Bearer WHDWCGnwWA2C8PRfQSdXJxjXp0G6ULRaRkkd6t5B6h8',
      },
      data,
    };
    return requestJson(
      'https://accounts.pixiv.net/api/provisional-accounts/create',
      options,
    ).then(data => data.body);
  }

  // require auth
  userState() {
    return this.requestUrl(`/v1/user/me/state`);
  }

  editUserAccount(fields) {
    if (!fields) {
      return Promise.reject(new Error('fields required'));
    }

    const data = qs.stringify(
      {
        current_password: fields.currentPassword,
        new_user_account: fields.pixivId, // changeable once per account
        new_password: fields.newPassword, // required if current account is provisional
        new_mail_address: fields.email,
      },
      { skipNulls: true }
    );
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };

    return this.requestUrl(
      'https://accounts.pixiv.net/api/account/edit',
      options
    );
  }

  sendAccountVerificationEmail() {
    const options = {
      method: 'POST',
    };
    return this.requestUrl('/v1/mail-authentication/send', options);
  }

  searchIllust(word, options) {
    if (!word) {
      return Promise.reject(new Error('word required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          word,
          search_target: 'partial_match_for_tags',
          sort: 'date_desc',
        },
        options
      )
    );
    return this.requestUrl(`/v1/search/illust?${queryString}`);
  }

  searchIllustPopularPreview(word, options) {
    if (!word) {
      return Promise.reject(new Error('word required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          word,
          search_target: 'partial_match_for_tags',
        },
        options
      )
    );
    return this.requestUrl(`/v1/search/popular-preview/illust?${queryString}`);
  }

  searchNovel(word, options) {
    if (!word) {
      return Promise.reject(new Error('word required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          word,
          search_target: 'partial_match_for_tags',
          // Same defaults as pixivpy and PixEz: also match plain keywords
          // and tags translated from other languages.
          merge_plain_keyword_results: true,
          include_translated_tag_results: true,
          sort: 'date_desc',
        },
        options
      )
    );
    return this.requestUrl(`/v1/search/novel?${queryString}`);
  }

  searchNovelPopularPreview(word, options) {
    if (!word) {
      return Promise.reject(new Error('word required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          word,
          search_target: 'partial_match_for_tags',
          // Same defaults as pixivpy and PixEz: also match plain keywords
          // and tags translated from other languages.
          merge_plain_keyword_results: true,
          include_translated_tag_results: true,
        },
        options
      )
    );
    return this.requestUrl(`/v1/search/popular-preview/novel?${queryString}`);
  }

  searchIllustBookmarkRanges(word, options) {
    if (!word) {
      return Promise.reject('word required');
    }
    const queryString = qs.stringify(
      Object.assign(
        {
          word,
          search_target: 'partial_match_for_tags',
        },
        options
      )
    );
    return this.requestUrl(`/v1/search/bookmark-ranges/illust?${queryString}`);
  }

  searchNovelBookmarkRanges(word, options) {
    if (!word) {
      return Promise.reject('word required');
    }
    const queryString = qs.stringify(
      Object.assign(
        {
          word,
          search_target: 'partial_match_for_tags',
        },
        options
      )
    );
    return this.requestUrl(`/v1/search/bookmark-ranges/novel?${queryString}`);
  }

  searchUser(word) {
    if (!word) {
      return Promise.reject(new Error('word required'));
    }
    const queryString = qs.stringify(
      Object.assign({
        word,
      })
    );
    return this.requestUrl(`/v1/search/user?${queryString}`);
  }

  // deprecated
  searchAutoComplete(word) {
    if (!word) {
      return Promise.reject('word required');
    }
    const queryString = qs.stringify(
      Object.assign({
        word,
      })
    );
    return this.requestUrl(`/v1/search/autocomplete?${queryString}`);
  }

  searchAutoCompleteV2(word) {
    if (!word) {
      return Promise.reject('word required');
    }
    const queryString = qs.stringify(
      Object.assign({
        word,
      })
    );
    return this.requestUrl(`/v2/search/autocomplete?${queryString}`);
  }

  userDetail(id, options) {
    if (!id) {
      return Promise.reject(new Error('user_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          user_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/detail?${queryString}`);
  }

  userIllusts(id, options) {
    if (!id) {
      return Promise.reject(new Error('user_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          user_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/illusts?${queryString}`);
  }

  userNovels(id, options) {
    if (!id) {
      return Promise.reject(new Error('user_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          user_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/novels?${queryString}`);
  }

  userBookmarksIllust(id, options) {
    if (!id) {
      return Promise.reject(new Error('user_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          user_id: id,
          restrict: 'public',
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/bookmarks/illust?${queryString}`);
  }

  userBookmarkIllustTags(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          restrict: 'public',
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/bookmark-tags/illust?${queryString}`);
  }

  illustBookmarkDetail(id, options) {
    if (!id) {
      return Promise.reject(new Error('illust_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          illust_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v2/illust/bookmark/detail?${queryString}`);
  }

  userBookmarksNovel(id, options) {
    if (!id) {
      return Promise.reject(new Error('user_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          user_id: id,
          restrict: 'public',
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/bookmarks/novel?${queryString}`);
  }

  userBookmarkNovelTags(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          restrict: 'public',
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/bookmark-tags/novel?${queryString}`);
  }

  illustWalkthrough() {
    return this.requestUrl(`/v1/walkthrough/illusts`);
  }

  // deprecated, use illustCommentsV3
  illustComments(id, options) {
    return this.illustCommentsV3(id, options);
  }

  // deprecated, use illustCommentsV3
  illustCommentsV2(id, options) {
    return this.illustCommentsV3(id, options);
  }

  illustCommentsV3(id, options) {
    if (!id) {
      return Promise.reject(new Error('illust_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          illust_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v3/illust/comments?${queryString}`);
  }

  illustCommentReplies(id) {
    if (!id) {
      return Promise.reject(new Error('comment_id required'));
    }
    const queryString = qs.stringify({ comment_id: id });
    return this.requestUrl(`/v1/illust/comment/replies?${queryString}`);
  }

  illustCommentRepliesV2(id) {
    if (!id) {
      return Promise.reject(new Error('comment_id required'));
    }
    const queryString = qs.stringify({ comment_id: id });
    return this.requestUrl(`/v2/illust/comment/replies?${queryString}`);
  }

  illustRelated(id, options) {
    if (!id) {
      return Promise.reject(new Error('illust_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          illust_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v2/illust/related?${queryString}`);
  }

  illustDetail(id, options) {
    if (!id) {
      return Promise.reject(new Error('illust_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          illust_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v1/illust/detail?${queryString}`);
  }

  illustNew(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          content_type: 'illust',
        },
        options
      )
    );
    return this.requestUrl(`/v1/illust/new?${queryString}`);
  }

  illustFollow(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          restrict: 'all',
        },
        options
      )
    );
    return this.requestUrl(`/v2/illust/follow?${queryString}`);
  }

  illustRecommended(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          include_ranking_illusts: true,
        },
        options
      )
    );
    return this.requestUrl(`/v1/illust/recommended?${queryString}`);
  }

  illustRanking(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          mode: 'day',
        },
        options
      )
    );
    return this.requestUrl(`/v1/illust/ranking?${queryString}`);
  }

  illustMyPixiv() {
    return this.requestUrl('/v2/illust/mypixiv');
  }

  illustAddComment(id, comment, parentCommentId) {
    if (!id) {
      return Promise.reject(new Error('illust_id required'));
    }
    if (!comment) {
      return Promise.reject(new Error('comment required'));
    }
    const data = qs.stringify({
      illust_id: id,
      comment,
      parent_comment_id: parentCommentId,
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl(`/v1/illust/comment/add`, options);
  }

  novelAddComment(id, comment, parentCommentId) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }
    if (!comment) {
      return Promise.reject(new Error('comment required'));
    }
    const data = qs.stringify({
      novel_id: id,
      comment,
      parent_comment_id: parentCommentId,
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl(`/v1/novel/comment/add`, options);
  }

  trendingTagsIllust(options) {
    const queryString = qs.stringify(Object.assign({}, options));
    return this.requestUrl(`/v1/trending-tags/illust?${queryString}`);
  }

  trendingTagsNovel(options) {
    const queryString = qs.stringify(Object.assign({}, options));
    return this.requestUrl(`/v1/trending-tags/novel?${queryString}`);
  }

  bookmarkIllust(id, restrict, tags) {
    if (!id) {
      return Promise.reject(new Error('illust_id required'));
    }
    if (restrict && ['public', 'private'].indexOf(restrict) === -1) {
      return Promise.reject(new Error('invalid restrict value'));
    }
    if (tags && !Array.isArray(tags)) {
      return Promise.reject(new Error('invalid tags value'));
    }
    const data = qs.stringify({
      illust_id: id,
      restrict: restrict || 'public',
      tags: tags && tags.length ? tags : undefined,
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl('/v2/illust/bookmark/add', options);
  }

  unbookmarkIllust(id) {
    if (!id) {
      return Promise.reject(new Error('illust_id required'));
    }
    const data = qs.stringify({
      illust_id: id,
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl('/v1/illust/bookmark/delete', options);
  }

  bookmarkNovel(id, restrict, tags) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }
    if (restrict && ['public', 'private'].indexOf(restrict) === -1) {
      return Promise.reject(new Error('invalid restrict value'));
    }
    if (tags && !Array.isArray(tags)) {
      return Promise.reject(new Error('invalid tags value'));
    }
    const data = qs.stringify({
      novel_id: id,
      restrict: restrict || 'public',
      tags: tags && tags.length ? tags : undefined,
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl('/v2/novel/bookmark/add', options);
  }

  unbookmarkNovel(id) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }
    const data = qs.stringify({
      novel_id: id,
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl('/v1/novel/bookmark/delete', options);
  }

  followUser(id, restrict) {
    if (!id) {
      return Promise.reject(new Error('user_id required'));
    }
    if (restrict && ['public', 'private'].indexOf(restrict) === -1) {
      return Promise.reject(new Error('invalid restrict value'));
    }
    const data = qs.stringify({
      user_id: id,
      restrict: restrict || 'public',
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl('/v1/user/follow/add', options);
  }

  unfollowUser(id) {
    if (!id) {
      return Promise.reject(new Error('user_id required'));
    }
    const data = qs.stringify({
      user_id: id,
      restrict: 'public',
    });
    //
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl('/v1/user/follow/delete', options);
  }

  mangaRecommended(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          include_ranking_label: true,
        },
        options
      )
    );
    return this.requestUrl(`/v1/manga/recommended?${queryString}`);
  }

  mangaNew(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          content_type: 'manga',
        },
        options
      )
    );
    return this.requestUrl(`/v1/illust/new?${queryString}`);
  }

  novelRecommended(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          include_ranking_novels: true,
        },
        options
      )
    );
    return this.requestUrl(`/v1/novel/recommended?${queryString}`);
  }

  novelNew(options) {
    const queryString = qs.stringify(options);
    return this.requestUrl(`/v1/novel/new?${queryString}`);
  }

  novelComments(id, options) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          novel_id: id,
          include_total_comments: true,
        },
        options
      )
    );
    return this.requestUrl(`/v1/novel/comments?${queryString}`);
  }

  novelCommentsV2(id, options) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          novel_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v2/novel/comments?${queryString}`);
  }

  novelCommentsV3(id, options) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          novel_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v3/novel/comments?${queryString}`);
  }

  novelCommentReplies(id) {
    if (!id) {
      return Promise.reject(new Error('comment_id required'));
    }
    const queryString = qs.stringify({ comment_id: id });
    return this.requestUrl(`/v1/novel/comment/replies?${queryString}`);
  }

  novelCommentRepliesV2(id) {
    if (!id) {
      return Promise.reject(new Error('comment_id required'));
    }
    const queryString = qs.stringify({ comment_id: id });
    return this.requestUrl(`/v2/novel/comment/replies?${queryString}`);
  }

  novelSeries(id) {
    if (!id) {
      return Promise.reject(new Error('series_id required'));
    }

    const queryString = qs.stringify({ series_id: id });
    return this.requestUrl(`/v1/novel/series?${queryString}`);
  }

  novelDetail(id) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }

    const queryString = qs.stringify({ novel_id: id });
    return this.requestUrl(`/v2/novel/detail?${queryString}`);
  }

  // deprecated, use novelWebview
  novelText(id) {
    // if (!id) {
    //   return Promise.reject(new Error('novel_id required'));
    // }
    // const queryString = qs.stringify({ novel_id: id });
    // return this.requestUrl(`/v1/novel/text?${queryString}`);
    return this.novelWebview(id, false);
  }

  async novelWebview(id, raw) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }
    const queryString = qs.stringify({ id, viewer_version: '20221031_ai' });
    const response = await this.requestUrl(
      `/webview/v2/novel?${queryString}`,
      { timeoutMs: NOVEL_TIMEOUT_MS },
    );
    if (raw) {
      return response;
    }
    // parse novel key value from json string
    try {
      const regex = /novel:\s({.+}),/;
      const match = response.match(regex);
      if (match) {
        const novelKeyValue = match[1];
        const novelObject = JSON.parse(novelKeyValue);
        return novelObject;
      }
    } catch (err) {
      return err;
    }
    return '';
  }

  novelFollow(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          restrict: 'all',
        },
        options
      )
    );
    return this.requestUrl(`/v1/novel/follow?${queryString}`);
  }

  novelMyPixiv() {
    return this.requestUrl('/v1/novel/mypixiv');
  }

  novelRanking(options) {
    const queryString = qs.stringify(
      Object.assign(
        {
          mode: 'day',
        },
        options
      )
    );
    return this.requestUrl(`/v1/novel/ranking?${queryString}`);
  }

  // The app API cannot filter a ranking by language, the mobile website can. It
  // answers with { rankingDate, ranking: [{ novelId, rank }] } to anybody, so
  // neither the token nor cookies are sent.
  // eslint-disable-next-line class-methods-use-this
  async novelRankingByLanguage({ mode, workLang, page = 1, date }) {
    const queryString = qs.stringify({ mode, work_lang: workLang, page, date });
    const options = {
      credentials: 'omit',
      headers: {
        Accept: 'application/json, text/plain, */*',
        Referer: `https://www.pixiv.net/novel/ranking.php?mode=${mode}`,
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
        'X-Requested-With': 'XMLHttpRequest',
      },
    };
    let response;
    try {
      response = await callApi(
        `https://www.pixiv.net/touch/ajax/ranking/novel?${queryString}`,
        options,
      );
    } catch (err) {
      // The website may refuse with a whole HTML page, which is no message.
      throw options.failedStatus
        ? new Error(`Pixiv answered with status ${options.failedStatus}`)
        : err;
    }
    if (response.error !== false || !response.body) {
      throw new Error('Pixiv answered with no ranking');
    }
    return response.body;
  }

  novelBookmarkDetail(id, options) {
    if (!id) {
      return Promise.reject(new Error('novel_id required'));
    }

    const queryString = qs.stringify(
      Object.assign(
        {
          novel_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v2/novel/bookmark/detail?${queryString}`);
  }

  userRecommended(options) {
    const queryString = qs.stringify(Object.assign({}, options));
    return this.requestUrl(`/v1/user/recommended?${queryString}`);
  }

  userFollowing(id, options) {
    if (!id) {
      return Promise.reject('user_id required');
    }
    const queryString = qs.stringify(
      Object.assign(
        {
          user_id: id,
          restrict: 'public',
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/following?${queryString}`);
  }

  userFollowDetail(id) {
    if (!id) {
      return Promise.reject('user_id required');
    }
    const queryString = qs.stringify({ user_id: id });
    return this.requestUrl(`/v1/user/follow/detail?${queryString}`);
  }

  userFollower(id, options) {
    if (!id) {
      return Promise.reject('user_id required');
    }
    const queryString = qs.stringify(
      Object.assign(
        {
          user_id: id,
        },
        options
      )
    );
    return this.requestUrl(`/v1/user/follower?${queryString}`);
  }

  userMyPixiv(id) {
    if (!id) {
      return Promise.reject('user_id required');
    }
    const queryString = qs.stringify({ user_id: id });
    return this.requestUrl(`/v1/user/mypixiv?${queryString}`);
  }

  ugoiraMetaData(id) {
    if (!id) {
      return Promise.reject('illust_id required');
    }
    const queryString = qs.stringify({ illust_id: id });
    return this.requestUrl(`/v1/ugoira/metadata?${queryString}`);
  }

  aiShowSettings() {
    return this.requestUrl('/v1/user/ai-show-settings');
  }

  toggleAIShowSettings(isToggle) {
    if (isToggle === undefined) {
      return Promise.reject(new Error('is_toggle required'));
    }
    const data = qs.stringify({
      show_ai: isToggle,
    });
    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      data,
    };
    return this.requestUrl('/v1/user/ai-show-settings/edit', options);
  }

  setLanguage(lang) {
    this.headers['Accept-Language'] = lang;
  }

  requestUrl(url, options) {
    if (!url) {
      return Promise.reject('Url cannot be empty');
    }
    options = options || {};
    options.headers = Object.assign(
      this.getDefaultHeaders(),
      options.headers || {}
    );
    const { session } = this;
    const accessToken = this.auth && this.auth.access_token;
    if (accessToken) {
      options.headers.Authorization = `Bearer ${accessToken}`;
    }
    return callApi(url, options)
      .then(json => json)
      .catch(async err => {
        if (this.rememberPassword) {
          if (this.username && this.password) {
            return this.login(this.username, this.password).then(() => {
              options.headers.Authorization = `Bearer ${
                this.auth.access_token
              }`;
              return callApi(url, options);
            });
          }
        }
        // The app starts with the saved token, or none, while a new one is
        // fetched. If that is why the server refused, ask again with the new
        // one.
        if (options.failedStatus === 400 || options.failedStatus === 401) {
          if (this.refreshing) {
            await this.refreshing.catch(() => {});
          }
          const newToken = this.auth && this.auth.access_token;
          if (
            this.session === session &&
            newToken &&
            newToken !== accessToken
          ) {
            options.headers.Authorization = `Bearer ${newToken}`;
            return callApi(url, options);
          }
        }
        throw err;
      });
  }
}

module.exports = PixivApi;
