import {
  CHECK_INTERVAL_MS,
  DEFAULT_RELEASE_PAGE_URL,
  compareVersions,
  createAppUpdater,
  extractSha256,
  isAllowedDownloadUrl,
  parseReleaseInfo,
  parseVersion,
  selectApkAsset,
} from '../../src/common/helpers/appUpdater';

const SAMPLE_RELEASE = {
  tag_name: 'v6.1.0',
  name: 'v6.1.0 — In-app update',
  body: 'Added in-app APK updater.',
  draft: false,
  prerelease: false,
  html_url: 'https://github.com/andrew05060414/pxview/releases/tag/v6.1.0',
  published_at: '2026-12-31T08:00:00Z',
  assets: [
    {
      name: 'PxViewR-v6.1.0-arm64-v8a.apk',
      size: 28326638,
      digest:
        'sha256:cc9eaf5b5a8f4bcf7fc034de7bb6b7393afd163cebc59f29ab8703fdee5e123a',
      browser_download_url:
        'https://github.com/andrew05060414/pxview/releases/download/v6.1.0/PxViewR-v6.1.0-arm64-v8a.apk',
    },
    {
      name: 'PxViewR-v6.1.0-armeabi-v7a.apk',
      size: 27363800,
      digest:
        'sha256:edebe8779af3831e015ec6ae08711a004935fb419a7c8d4bb09ab821171b4fb4',
      browser_download_url:
        'https://github.com/andrew05060414/pxview/releases/download/v6.1.0/PxViewR-v6.1.0-armeabi-v7a.apk',
    },
    {
      name: 'PxViewR-v6.1.0-universal.apk',
      size: 51293512,
      digest:
        'sha256:ed5e327a4396c1473e85d1c7a4aaaa79bacc03897fe96087b2cceccf2ef2f75c',
      browser_download_url:
        'https://github.com/andrew05060414/pxview/releases/download/v6.1.0/PxViewR-v6.1.0-universal.apk',
    },
  ],
};

const createMemoryStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    getItem: jest.fn(async (key) => (map.has(key) ? map.get(key) : null)),
    setItem: jest.fn(async (key, value) => {
      map.set(key, value);
    }),
  };
};

const createHarness = (overrides = {}) => {
  let currentTime = 1_700_000_000_000;
  let appStateListener = null;
  const files = new Map();
  let lastProgressCb = null;
  let cancelFn = jest.fn();
  let resolveFetch = null;
  let rejectFetch = null;
  let resolveFetchStarted = null;
  let fetchStarted = new Promise((resolve) => {
    resolveFetchStarted = resolve;
  });
  let downloadMode = 'resolve';
  let downloadStatus = 200;
  let downloadRedirects = [];

  const nativeModule = {
    getUpdatesDir: jest.fn(async () => '/cache/updates'),
    cleanupOldApks: jest.fn(async () => 0),
    canRequestPackageInstalls: jest.fn(async () => true),
    openUnknownSourcesSettings: jest.fn(async () => true),
    verifyApk: jest.fn(async () => ({ valid: true })),
    installApk: jest.fn(async () => true),
    ...overrides.nativeModule,
  };

  const blobUtil = {
    fs: {
      exists: jest.fn(async (p) => files.has(p)),
      unlink: jest.fn(async (p) => {
        files.delete(p);
      }),
      stat: jest.fn(async (p) => ({ size: files.get(p) || 0 })),
      mv: jest.fn(async (from, to) => {
        if (files.has(from)) {
          files.set(to, files.get(from));
          files.delete(from);
        }
      }),
    },
    config: jest.fn(({ path }) => ({
      fetch: jest.fn(() => {
        const promise = new Promise((resolve, reject) => {
          resolveFetch = () => {
            files.set(path, 123456);
            resolve({
              info: () => ({
                status: downloadStatus,
                redirects: downloadRedirects,
              }),
            });
          };
          rejectFetch = reject;
          if (downloadMode === 'resolve') {
            resolveFetch();
          } else if (downloadMode === 'reject') {
            reject(new Error('network down'));
          }
        });
        promise.progress = jest.fn((_opts, cb) => {
          lastProgressCb = cb;
          return promise;
        });
        promise.cancel = cancelFn;
        if (resolveFetchStarted) {
          resolveFetchStarted();
        }
        return promise;
      }),
    })),
  };

  const storage = overrides.storage || createMemoryStorage();
  const notify = jest.fn();
  const openUrl = jest.fn();
  const fetchMock =
    overrides.fetch ||
    jest.fn(async () => ({
      status: 200,
      headers: {},
      json: async () => SAMPLE_RELEASE,
    }));

  const appState = {
    addEventListener: jest.fn((_type, fn) => {
      appStateListener = fn;
      return {
        remove: jest.fn(() => {
          if (appStateListener === fn) {
            appStateListener = null;
          }
        }),
      };
    }),
  };

  const updater = createAppUpdater({
    getPlatform: overrides.getPlatform || (() => 'android'),
    getNativeModule: () =>
      overrides.nativeUnavailable ? null : nativeModule,
    storage,
    fetch: fetchMock,
    blobUtil,
    deviceInfo: {
      getVersion: () => overrides.currentVersion || '6.0.3',
      supportedAbis: async () => overrides.abis || ['arm64-v8a', 'armeabi-v7a'],
    },
    appState,
    isExpBuild: overrides.isExpBuild || (() => false),
    openUrl,
    now: () => currentTime,
    notify,
  });

  return {
    updater,
    nativeModule,
    blobUtil,
    storage,
    notify,
    openUrl,
    fetchMock,
    files,
    advanceTime: (ms) => {
      currentTime += ms;
    },
    emitAppState: (next) => {
      if (appStateListener) {
        appStateListener(next);
      }
    },
    setDownloadMode: (mode) => {
      downloadMode = mode;
    },
    setDownloadStatus: (status) => {
      downloadStatus = status;
    },
    setDownloadRedirects: (redirects) => {
      downloadRedirects = redirects;
    },
    getProgressCb: () => lastProgressCb,
    getCancelFn: () => cancelFn,
    waitForDownloadStart: () => fetchStarted,
    resetDownloadWait: () => {
      fetchStarted = new Promise((resolve) => {
        resolveFetchStarted = resolve;
      });
    },
    getRejectFetch: () => rejectFetch,
    finishDownload: () => resolveFetch && resolveFetch(),
    failDownload: (err) => rejectFetch && rejectFetch(err),
  };
};

describe('appUpdater pure helpers', () => {
  it('parses and compares semantic versions including v prefix and numeric ordering', () => {
    expect(parseVersion('v6.10.2')).toEqual({
      normalized: '6.10.2',
      core: [6, 10, 2],
      prerelease: '',
    });
    expect(compareVersions('v6.10.0', '6.2.9')).toBe(1);
    expect(compareVersions('6.0.3', 'v6.0.3')).toBe(0);
    expect(compareVersions('6.1.0-beta.1', '6.1.0')).toBe(-1);
    expect(compareVersions('invalid', '6.0.3')).toBeNull();
  });

  it('prefers matching ABI, falls back to universal, and rejects incompatible or untrusted URLs', () => {
    expect(
      selectApkAsset(SAMPLE_RELEASE.assets, ['arm64-v8a', 'armeabi-v7a']).name,
    ).toBe('PxViewR-v6.1.0-arm64-v8a.apk');
    expect(selectApkAsset(SAMPLE_RELEASE.assets, ['x86_64']).name).toBe(
      'PxViewR-v6.1.0-universal.apk',
    );
    expect(
      selectApkAsset([SAMPLE_RELEASE.assets[0]], ['x86_64']),
    ).toBeNull();

    expect(
      isAllowedDownloadUrl(
        'https://github.com/andrew05060414/pxview/releases/download/v6.1.0/PxViewR-v6.1.0-arm64-v8a.apk',
      ),
    ).toBe(true);
    expect(
      isAllowedDownloadUrl(
        'https://objects.githubusercontent.com/github-production-release-asset/123',
      ),
    ).toBe(true);
    expect(isAllowedDownloadUrl('http://github.com/andrew05060414/pxview/releases/download/v6.1.0/a.apk')).toBe(false);
    expect(isAllowedDownloadUrl('https://evil.example/a.apk')).toBe(false);
  });

  it('extracts sha256 from asset digest or release body fallback', () => {
    expect(extractSha256(SAMPLE_RELEASE.assets[0], '')).toBe(
      'cc9eaf5b5a8f4bcf7fc034de7bb6b7393afd163cebc59f29ab8703fdee5e123a',
    );
    const bodyHash =
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    expect(
      extractSha256(
        { name: 'PxViewR-v6.1.0-arm64-v8a.apk' },
        `${bodyHash}  PxViewR-v6.1.0-arm64-v8a.apk`,
      ),
    ).toBe(bodyHash);
  });

  it('sanitizes foreign release html_url and skips prereleases', () => {
    expect(
      parseReleaseInfo(
        { ...SAMPLE_RELEASE, html_url: 'https://evil.example/phish' },
        ['arm64-v8a'],
      ).htmlUrl,
    ).toBe(DEFAULT_RELEASE_PAGE_URL);
    expect(
      parseReleaseInfo({ ...SAMPLE_RELEASE, prerelease: true }, ['arm64-v8a']),
    ).toBeNull();
  });
});

describe('appUpdater controller', () => {
  it('skips silently on iOS and exp builds for automatic checks', async () => {
    const ios = createHarness({ getPlatform: () => 'ios' });
    expect(await ios.updater.checkForUpdates({ manual: true })).toEqual({
      status: 'skipped',
      reason: 'platform',
    });
    expect(ios.fetchMock).not.toHaveBeenCalled();

    const exp = createHarness({ isExpBuild: () => true });
    expect(await exp.updater.checkForUpdates({ manual: false })).toEqual({
      status: 'skipped',
      reason: 'exp',
    });
    expect(exp.fetchMock).not.toHaveBeenCalled();
  });

  it('throttles automatic checks, respects dismissed versions, and bypasses both on manual checks', async () => {
    const h = createHarness();
    const first = await h.updater.checkForUpdates({ manual: false });
    expect(first.status).toBe('available');
    expect(h.updater.snapshot().release.asset.name).toBe(
      'PxViewR-v6.1.0-arm64-v8a.apk',
    );

    const throttled = await h.updater.checkForUpdates({ manual: false });
    expect(throttled).toEqual({ status: 'throttled', reason: 'interval' });
    expect(h.fetchMock).toHaveBeenCalledTimes(1);

    await h.updater.dismissCurrentVersion();
    h.advanceTime(CHECK_INTERVAL_MS + 1000);
    const dismissed = await h.updater.checkForUpdates({ manual: false });
    expect(dismissed.status).toBe('dismissed');
    expect(h.updater.snapshot().phase).toBe('idle');

    const manual = await h.updater.checkForUpdates({ manual: true });
    expect(manual.status).toBe('available');
    expect(h.updater.snapshot().phase).toBe('available');
  });

  it('backs off quietly on 403 rate limit during auto checks and notifies on manual checks', async () => {
    const fetchMock = jest.fn(async () => ({
      status: 403,
      headers: { 'X-RateLimit-Reset': String(1_700_007_200) },
      json: async () => ({}),
    }));
    const h = createHarness({ fetch: fetchMock });

    expect(await h.updater.checkForUpdates({ manual: false })).toEqual({
      status: 'error',
      reason: 'rateLimit',
    });
    expect(h.notify).not.toHaveBeenCalled();

    expect(await h.updater.checkForUpdates({ manual: false })).toEqual({
      status: 'throttled',
      reason: 'rateLimit',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await h.updater.checkForUpdates({
      manual: true,
      messages: { rateLimited: 'Rate limited' },
    });
    expect(h.notify).toHaveBeenCalledWith('Rate limited');
  });

  it('downloads, tracks progress, verifies sha256/apk, handles permission grant resume, and installs', async () => {
    const h = createHarness({
      nativeModule: {
        canRequestPackageInstalls: jest
          .fn()
          .mockResolvedValueOnce(false)
          .mockResolvedValueOnce(true),
      },
    });
    await h.updater.checkForUpdates({ manual: true });
    h.setDownloadMode('manual');

    const downloadPromise = h.updater.startDownload();
    await h.waitForDownloadStart();
    expect(h.updater.snapshot().phase).toBe('downloading');
    h.getProgressCb()(1024, 4096);
    expect(h.updater.snapshot().progress).toBeCloseTo(0.25);

    h.finishDownload();
    const res = await downloadPromise;
    expect(res.status).toBe('permissionNeeded');
    expect(h.nativeModule.verifyApk).toHaveBeenCalledWith(
      '/cache/updates/PxViewR-v6.1.0-arm64-v8a.apk',
      SAMPLE_RELEASE.assets[0].digest.replace('sha256:', ''),
    );
    expect(h.updater.snapshot().phase).toBe('permissionNeeded');

    await h.updater.openInstallPermissionAndWait();
    expect(h.nativeModule.openUnknownSourcesSettings).toHaveBeenCalledTimes(1);
    h.emitAppState('active');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(h.nativeModule.installApk).toHaveBeenCalledWith(
      '/cache/updates/PxViewR-v6.1.0-arm64-v8a.apk',
    );
    expect(h.updater.snapshot().phase).toBe('idle');
  });

  it('deletes corrupt APK on verify failure, blocks HTTP errors and unsafe redirects, and supports browser fallback', async () => {
    const h = createHarness({
      nativeModule: {
        verifyApk: jest.fn(async () => {
          const err = new Error('Signature mismatch');
          err.code = 'E_SIGNATURE_MISMATCH';
          throw err;
        }),
      },
    });
    await h.updater.checkForUpdates({ manual: true });

    const verifyFail = await h.updater.startDownload();
    expect(verifyFail).toEqual({
      status: 'error',
      reason: 'E_SIGNATURE_MISMATCH',
    });
    expect(h.updater.snapshot().phase).toBe('downloadFailed');
    expect(h.files.has('/cache/updates/PxViewR-v6.1.0-arm64-v8a.apk')).toBe(false);

    h.updater.openReleasePage();
    expect(h.openUrl).toHaveBeenCalledWith(SAMPLE_RELEASE.html_url);

    h.setDownloadStatus(404);
    const httpFail = await h.updater.retryDownload();
    expect(httpFail).toEqual({ status: 'error', reason: 'E_HTTP_404' });

    h.setDownloadStatus(200);
    h.setDownloadRedirects(['https://evil.example/payload.apk']);
    const redirectFail = await h.updater.retryDownload();
    expect(redirectFail).toEqual({ status: 'error', reason: 'E_UNSAFE_REDIRECT' });
  });

  it('cancels an in-flight download cleanly', async () => {
    const h = createHarness();
    await h.updater.checkForUpdates({ manual: true });
    h.setDownloadMode('manual');

    const pending = h.updater.startDownload();
    await h.waitForDownloadStart();

    await h.updater.cancelDownload();
    expect(h.getCancelFn()).toHaveBeenCalledTimes(1);
    expect(h.updater.snapshot().phase).toBe('available');
    h.finishDownload();
    expect(await pending).toEqual({ status: 'cancelled' });
  });

  it('ignores stale settlement from a cancelled download after retry starts', async () => {
    const h = createHarness();
    await h.updater.checkForUpdates({ manual: true });
    h.setDownloadMode('manual');

    const firstAttempt = h.updater.startDownload();
    await h.waitForDownloadStart();
    const failFirst = h.getRejectFetch();

    await h.updater.cancelDownload();
    h.resetDownloadWait();
    const secondAttempt = h.updater.retryDownload();
    await h.waitForDownloadStart();

    // Late failure from the cancelled attempt must not tear down the retry.
    failFirst(new Error('stale abort'));
    expect(await firstAttempt).toEqual({ status: 'cancelled' });
    expect(h.updater.snapshot().phase).toBe('downloading');

    h.finishDownload();
    expect((await secondAttempt).status).toBe('installing');
  });
});
