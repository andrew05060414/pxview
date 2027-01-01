import {
  AppState,
  DeviceEventEmitter,
  NativeModules,
  Platform,
} from 'react-native';
import DeviceInfo from 'react-native-device-info';
import RNFetchBlob from 'react-native-blob-util';

const EXP_BUNDLE_ID = 'com.utopia.pxviewr.exp';
const defaultIsExpBuild = () => {
  try {
    return DeviceInfo.getBundleId() === EXP_BUNDLE_ID;
  } catch (e) {
    return false;
  }
};

export const RELEASES_LATEST_URL =
  'https://api.github.com/repos/andrew05060414/pxview/releases/latest';
export const DEFAULT_RELEASE_PAGE_URL =
  'https://github.com/andrew05060414/pxview/releases/latest';
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const RATE_LIMIT_BACKOFF_MS = 60 * 60 * 1000;
export const REQUEST_TIMEOUT_MS = 10000;
export const STARTUP_CHECK_DELAY_MS = 2500;
export const STORAGE_KEY = 'pxview.appUpdater.state.v1';
export const MAX_APK_BYTES = 300 * 1024 * 1024;

const KNOWN_ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'];
const RELEASE_DOWNLOAD_PATH_PREFIX = '/andrew05060414/pxview/releases/download/';
const RELEASE_PAGE_PATH_PREFIX = '/andrew05060414/pxview/releases';

const INITIAL_SNAPSHOT = {
  phase: 'idle',
  currentVersion: '',
  release: null,
  progress: 0,
  bytesWritten: 0,
  bytesTotal: 0,
  errorCode: null,
  errorMessage: '',
  filePath: '',
};

const parseHttpsUrl = (raw) => {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  const match = trimmed.match(/^https:\/\/([^/?#]+)(\/[^?#]*)?([?#].*)?$/i);
  if (!match) {
    return null;
  }
  const authority = match[1];
  if (authority.includes('@')) {
    return null;
  }
  const host = authority.split(':')[0].toLowerCase();
  const pathname = match[2] || '/';
  return { href: trimmed, host, pathname };
};

export const isAllowedDownloadUrl = (raw) => {
  const parsed = parseHttpsUrl(raw);
  if (!parsed) {
    return false;
  }
  if (parsed.host === 'github.com') {
    return parsed.pathname.startsWith(RELEASE_DOWNLOAD_PATH_PREFIX);
  }
  return (
    parsed.host === 'githubusercontent.com' ||
    parsed.host.endsWith('.githubusercontent.com')
  );
};

export const isAllowedReleasePageUrl = (raw) => {
  const parsed = parseHttpsUrl(raw);
  if (!parsed) {
    return false;
  }
  return (
    parsed.host === 'github.com' &&
    parsed.pathname.startsWith(RELEASE_PAGE_PATH_PREFIX)
  );
};

export const parseVersion = (raw) => {
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.trim().replace(/^[vV]/, '');
  if (!cleaned) {
    return null;
  }
  const withoutBuild = cleaned.split('+')[0];
  const dashIndex = withoutBuild.indexOf('-');
  const coreRaw =
    dashIndex >= 0 ? withoutBuild.slice(0, dashIndex) : withoutBuild;
  const prerelease = dashIndex >= 0 ? withoutBuild.slice(dashIndex + 1) : '';
  const parts = coreRaw.split('.');
  if (
    parts.length === 0 ||
    parts.some((part) => !/^\d+$/.test(part))
  ) {
    return null;
  }
  return {
    normalized: prerelease ? `${coreRaw}-${prerelease}` : coreRaw,
    core: parts.map((part) => Number(part)),
    prerelease,
  };
};

export const compareVersions = (leftRaw, rightRaw) => {
  const left = parseVersion(leftRaw);
  const right = parseVersion(rightRaw);
  if (!left || !right) {
    return null;
  }
  const maxLen = Math.max(left.core.length, right.core.length);
  for (let i = 0; i < maxLen; i += 1) {
    const a = left.core[i] || 0;
    const b = right.core[i] || 0;
    if (a > b) {
      return 1;
    }
    if (a < b) {
      return -1;
    }
  }
  if (left.prerelease && !right.prerelease) {
    return -1;
  }
  if (!left.prerelease && right.prerelease) {
    return 1;
  }
  if (left.prerelease === right.prerelease) {
    return 0;
  }
  return left.prerelease > right.prerelease ? 1 : -1;
};

export const escapeRegExp = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const extractSha256 = (asset, releaseBody = '') => {
  if (asset && typeof asset.digest === 'string') {
    const digestMatch = asset.digest
      .trim()
      .match(/^(?:sha256:)?([a-fA-F0-9]{64})$/i);
    if (digestMatch) {
      return digestMatch[1].toLowerCase();
    }
  }
  if (asset && asset.name && typeof releaseBody === 'string' && releaseBody) {
    const escapedName = escapeRegExp(asset.name);
    const lines = releaseBody.split(/\r?\n/);
    const prefixRe = new RegExp(
      `([a-fA-F0-9]{64})\\s+\\*?${escapedName}(?:\\s|$)`,
    );
    const suffixRe = new RegExp(
      `${escapedName}[^a-fA-F0-9]{0,20}([a-fA-F0-9]{64})\\b`,
    );
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const prefixMatch = line.match(prefixRe);
      if (prefixMatch) {
        return prefixMatch[1].toLowerCase();
      }
      const suffixMatch = line.match(suffixRe);
      if (suffixMatch) {
        return suffixMatch[1].toLowerCase();
      }
    }
  }
  return '';
};

export const sanitizeApkFileName = (name, version) => {
  const safeName = typeof name === 'string' ? name.trim() : '';
  if (/^[A-Za-z0-9._-]+\.apk$/i.test(safeName)) {
    return safeName;
  }
  const safeVersion = String(version || 'latest').replace(/[^A-Za-z0-9._-]/g, '_');
  return `PxViewR-v${safeVersion}.apk`;
};

export const selectApkAsset = (assets, supportedAbis = [], releaseBody = '') => {
  if (!Array.isArray(assets)) {
    return null;
  }
  const apkAssets = assets.filter(
    (asset) =>
      asset &&
      typeof asset.name === 'string' &&
      /\.apk$/i.test(asset.name) &&
      isAllowedDownloadUrl(asset.browser_download_url),
  );
  if (apkAssets.length === 0) {
    return null;
  }

  const normalizedAbis = Array.isArray(supportedAbis)
    ? supportedAbis
        .filter((abi) => typeof abi === 'string')
        .map((abi) => abi.trim().toLowerCase())
        .filter(Boolean)
    : [];

  let chosen = null;
  for (let i = 0; i < normalizedAbis.length && !chosen; i += 1) {
    const abi = normalizedAbis[i];
    const abiPattern = new RegExp(`[-_]${escapeRegExp(abi)}\\.apk$`, 'i');
    chosen = apkAssets.find((asset) => abiPattern.test(asset.name)) || null;
  }
  if (!chosen) {
    chosen =
      apkAssets.find((asset) => /[-_]universal\.apk$/i.test(asset.name)) || null;
  }
  if (!chosen) {
    chosen =
      apkAssets.find(
        (asset) =>
          !KNOWN_ABIS.some((abi) =>
            new RegExp(`[-_]${escapeRegExp(abi)}\\.apk$`, 'i').test(asset.name),
          ),
      ) || null;
  }
  if (!chosen) {
    return null;
  }

  return {
    name: chosen.name,
    downloadUrl: chosen.browser_download_url,
    sizeBytes: Number(chosen.size) > 0 ? Number(chosen.size) : 0,
    sha256: extractSha256(chosen, releaseBody),
  };
};

export const parseReleaseInfo = (payload, supportedAbis = []) => {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  if (payload.draft || payload.prerelease) {
    return null;
  }
  const parsedVersion = parseVersion(payload.tag_name);
  if (!parsedVersion) {
    return null;
  }
  const asset = selectApkAsset(
    payload.assets,
    supportedAbis,
    typeof payload.body === 'string' ? payload.body : '',
  );
  if (!asset) {
    return null;
  }
  const htmlUrl = isAllowedReleasePageUrl(payload.html_url)
    ? payload.html_url
    : DEFAULT_RELEASE_PAGE_URL;
  return {
    tagName: payload.tag_name,
    version: parsedVersion.normalized,
    title:
      typeof payload.name === 'string' && payload.name.trim()
        ? payload.name.trim()
        : payload.tag_name,
    notes: typeof payload.body === 'string' ? payload.body.trim() : '',
    htmlUrl,
    publishedAt:
      typeof payload.published_at === 'string' ? payload.published_at : '',
    asset,
  };
};

export const formatBytes = (bytes) => {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) {
    return '0 B';
  }
  if (value < 1024) {
    return `${Math.round(value)} B`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

const readHeader = (headers, name) => {
  if (!headers) {
    return '';
  }
  if (typeof headers.get === 'function') {
    return headers.get(name) || headers.get(name.toLowerCase()) || '';
  }
  const lower = name.toLowerCase();
  const key = Object.keys(headers).find((k) => k.toLowerCase() === lower);
  return key ? String(headers[key]) : '';
};

const getDefaultNativeModule = () => NativeModules && NativeModules.PXAppUpdater;

const getDefaultPlatform = () => Platform.OS;

const getDefaultStorage = () => {
  // Lazy require keeps suites that import App/About/Settings without mocking
  // AsyncStorage v3 (ESM) working without changing global Jest setup.
  // eslint-disable-next-line global-require
  const mod = require('@react-native-async-storage/async-storage');
  return mod && mod.default ? mod.default : mod;
};

const defaultFetchWithTimeout = async (url, options, timeoutMs) => {
  const controller =
    typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => {
        controller.abort();
      }, timeoutMs)
    : null;
  try {
    return await fetch(url, {
      ...options,
      signal: controller ? controller.signal : undefined,
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
};

export function createAppUpdater(overrides = {}) {
  const getPlatform = overrides.getPlatform || getDefaultPlatform;
  const getNativeModule = overrides.getNativeModule || getDefaultNativeModule;
  const getStorage = overrides.storage ? () => overrides.storage : getDefaultStorage;
  const fetchFn = overrides.fetch || defaultFetchWithTimeout;
  const blobUtil = overrides.blobUtil || RNFetchBlob;
  const deviceInfo = overrides.deviceInfo || DeviceInfo;
  const appState = overrides.appState || AppState;
  const isExp = overrides.isExpBuild || defaultIsExpBuild;
  const openUrl =
    overrides.openUrl ||
    ((url) => {
      const openLink = require('./openLink').default;
      return openLink(url);
    });
  const now = overrides.now || (() => Date.now());
  const checkIntervalMs =
    overrides.checkIntervalMs !== undefined
      ? overrides.checkIntervalMs
      : CHECK_INTERVAL_MS;
  const timeoutMs =
    overrides.timeoutMs !== undefined ? overrides.timeoutMs : REQUEST_TIMEOUT_MS;
  const notify =
    overrides.notify ||
    ((message) => {
      if (message) {
        DeviceEventEmitter.emit('showToast', message);
      }
    });

  let state = { ...INITIAL_SNAPSHOT };
  let persisted = {
    lastCheckedAt: 0,
    rateLimitUntil: 0,
    dismissedVersion: '',
  };
  let persistedLoaded = false;
  let activeCheckPromise = null;
  let activeDownloadTask = null;
  let downloadCancelled = false;
  let downloadGeneration = 0;
  let permissionSub = null;
  let readyApk = { version: '', filePath: '' };
  let startupTimer = null;
  let cleanupStarted = false;
  const listeners = new Set();

  const emit = () => {
    listeners.forEach((listener) => {
      try {
        listener();
      } catch (e) {}
    });
  };

  const setState = (patch) => {
    state = { ...state, ...patch };
    emit();
  };

  const getCurrentVersion = () => {
    try {
      const value = deviceInfo.getVersion();
      return typeof value === 'string' ? value : '';
    } catch (e) {
      return '';
    }
  };

  const loadPersisted = async () => {
    if (persistedLoaded) {
      return persisted;
    }
    try {
      const raw = await getStorage().getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          persisted = {
            lastCheckedAt: Number(parsed.lastCheckedAt) || 0,
            rateLimitUntil: Number(parsed.rateLimitUntil) || 0,
            dismissedVersion:
              typeof parsed.dismissedVersion === 'string'
                ? parsed.dismissedVersion
                : '',
          };
        }
      }
    } catch (e) {}
    persistedLoaded = true;
    return persisted;
  };

  const savePersisted = async (patch) => {
    persisted = { ...persisted, ...patch };
    persistedLoaded = true;
    try {
      await getStorage().setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch (e) {}
  };

  const clearPermissionListener = () => {
    if (permissionSub && typeof permissionSub.remove === 'function') {
      permissionSub.remove();
    }
    permissionSub = null;
  };

  const safeUnlink = async (filePath) => {
    if (!filePath || !blobUtil || !blobUtil.fs || !blobUtil.fs.unlink) {
      return;
    }
    try {
      const exists = blobUtil.fs.exists
        ? await blobUtil.fs.exists(filePath)
        : true;
      if (exists) {
        await blobUtil.fs.unlink(filePath);
      }
    } catch (e) {}
  };

  const getSupportedAbis = async () => {
    if (deviceInfo && typeof deviceInfo.supportedAbis === 'function') {
      try {
        const abis = await deviceInfo.supportedAbis();
        if (Array.isArray(abis) && abis.length > 0) {
          return abis;
        }
      } catch (e) {}
    }
    return [];
  };

  const cleanupOldApks = async (keepFileName = '') => {
    if (getPlatform() !== 'android') {
      return 0;
    }
    const native = getNativeModule();
    if (!native || typeof native.cleanupOldApks !== 'function') {
      return 0;
    }
    try {
      return await native.cleanupOldApks(keepFileName);
    } catch (e) {
      return 0;
    }
  };

  const scheduleStartupCheck = (delayMs = STARTUP_CHECK_DELAY_MS) => {
    if (getPlatform() !== 'android' || isExp()) {
      return;
    }
    if (!cleanupStarted) {
      cleanupStarted = true;
      cleanupOldApks('');
    }
    if (startupTimer) {
      clearTimeout(startupTimer);
    }
    startupTimer = setTimeout(() => {
      startupTimer = null;
      checkForUpdates({ manual: false });
    }, delayMs);
    if (startupTimer && typeof startupTimer.unref === 'function') {
      startupTimer.unref();
    }
  };

  const disposeStartupTimer = () => {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
  };

  const checkForUpdates = async ({ manual = false, messages = {} } = {}) => {
    if (getPlatform() !== 'android') {
      return { status: 'skipped', reason: 'platform' };
    }
    if (!manual && isExp()) {
      return { status: 'skipped', reason: 'exp' };
    }
    if (
      state.phase === 'downloading' ||
      state.phase === 'verifying' ||
      state.phase === 'permissionNeeded'
    ) {
      return { status: 'busy' };
    }

    const currentVersion = getCurrentVersion();
    const meta = await loadPersisted();
    const currentTime = now();

    if (!manual) {
      if (meta.rateLimitUntil > currentTime) {
        return { status: 'throttled', reason: 'rateLimit' };
      }
      if (
        meta.lastCheckedAt > 0 &&
        currentTime - meta.lastCheckedAt < checkIntervalMs
      ) {
        return { status: 'throttled', reason: 'interval' };
      }
    }

    if (activeCheckPromise) {
      const pendingResult = await activeCheckPromise;
      if (manual && pendingResult.status === 'upToDate') {
        notify(messages.upToDate || '');
      }
      return pendingResult;
    }

    if (manual) {
      setState({
        phase: 'checking',
        currentVersion,
        errorCode: null,
        errorMessage: '',
      });
    }

    const runCheck = async () => {
      let response;
      try {
        response = await fetchFn(
          RELEASES_LATEST_URL,
          {
            method: 'GET',
            headers: {
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': '2022-11-28',
              'User-Agent': 'PxViewR-Android',
            },
          },
          timeoutMs,
        );
      } catch (e) {
        if (manual) {
          setState({ phase: 'idle' });
          notify(messages.checkFailed || '');
        }
        return { status: 'error', reason: 'network' };
      }

      if (!response || typeof response.status !== 'number') {
        if (manual) {
          setState({ phase: 'idle' });
          notify(messages.checkFailed || '');
        }
        return { status: 'error', reason: 'network' };
      }

      if (response.status === 403 || response.status === 429) {
        const resetHeader = readHeader(response.headers, 'x-ratelimit-reset');
        const resetSeconds = Number(resetHeader);
        const resetMs =
          Number.isFinite(resetSeconds) && resetSeconds > 0
            ? resetSeconds * 1000
            : 0;
        const rateLimitUntil = Math.max(
          currentTime + RATE_LIMIT_BACKOFF_MS,
          resetMs,
        );
        await savePersisted({
          lastCheckedAt: currentTime,
          rateLimitUntil,
        });
        if (manual) {
          setState({ phase: 'idle' });
          notify(messages.rateLimited || messages.checkFailed || '');
        }
        return { status: 'error', reason: 'rateLimit' };
      }

      if (response.status < 200 || response.status >= 300) {
        if (manual) {
          setState({ phase: 'idle' });
          notify(messages.checkFailed || '');
        }
        return { status: 'error', reason: `http_${response.status}` };
      }

      let payload;
      try {
        payload = await response.json();
      } catch (e) {
        if (manual) {
          setState({ phase: 'idle' });
          notify(messages.checkFailed || '');
        }
        return { status: 'error', reason: 'parse' };
      }

      await savePersisted({
        lastCheckedAt: currentTime,
        rateLimitUntil: 0,
      });

      const abis = await getSupportedAbis();
      const release = parseReleaseInfo(payload, abis);
      if (!release) {
        if (manual) {
          setState({ phase: 'idle' });
          notify(messages.noCompatibleApk || messages.checkFailed || '');
        }
        return { status: 'error', reason: 'no_asset' };
      }

      const comparison = compareVersions(release.version, currentVersion);
      if (comparison === null || comparison <= 0) {
        if (manual) {
          setState({ phase: 'idle', currentVersion });
          notify(messages.upToDate || '');
        }
        return { status: 'upToDate', currentVersion, release };
      }

      if (!manual && persisted.dismissedVersion === release.version) {
        return { status: 'dismissed', release };
      }

      setState({
        phase: 'available',
        currentVersion,
        release,
        progress: 0,
        bytesWritten: 0,
        bytesTotal: release.asset.sizeBytes || 0,
        errorCode: null,
        errorMessage: '',
        filePath:
          readyApk.version === release.version ? readyApk.filePath : '',
      });
      return { status: 'available', release };
    };

    activeCheckPromise = runCheck().finally(() => {
      activeCheckPromise = null;
    });
    return activeCheckPromise;
  };

  const launchInstaller = async (filePath) => {
    const native = getNativeModule();
    if (!native) {
      setState({
        phase: 'downloadFailed',
        errorCode: 'E_NATIVE_UNAVAILABLE',
        errorMessage: 'Updater native module is unavailable',
      });
      return { status: 'error', reason: 'E_NATIVE_UNAVAILABLE' };
    }
    const allowed = await native.canRequestPackageInstalls();
    if (!allowed) {
      setState({
        phase: 'permissionNeeded',
        filePath,
        errorCode: null,
        errorMessage: '',
      });
      return { status: 'permissionNeeded', filePath };
    }
    try {
      await native.installApk(filePath);
      setState({
        phase: 'idle',
        filePath,
        errorCode: null,
        errorMessage: '',
      });
      return { status: 'installing', filePath };
    } catch (e) {
      setState({
        phase: 'downloadFailed',
        filePath,
        errorCode: (e && e.code) || 'E_INSTALL_LAUNCH_FAILED',
        errorMessage: (e && e.message) || '',
      });
      return {
        status: 'error',
        reason: (e && e.code) || 'E_INSTALL_LAUNCH_FAILED',
      };
    }
  };

  const startDownload = async () => {
    const { release } = state;
    if (getPlatform() !== 'android' || !release || !release.asset) {
      return { status: 'skipped' };
    }
    if (state.phase === 'downloading' || state.phase === 'verifying') {
      return { status: 'busy' };
    }

    const native = getNativeModule();
    if (!native) {
      setState({
        phase: 'downloadFailed',
        errorCode: 'E_NATIVE_UNAVAILABLE',
        errorMessage: 'Updater native module is unavailable',
      });
      return { status: 'error', reason: 'E_NATIVE_UNAVAILABLE' };
    }

    if (
      readyApk.version === release.version &&
      readyApk.filePath &&
      blobUtil.fs &&
      blobUtil.fs.exists
    ) {
      try {
        const cachedExists = await blobUtil.fs.exists(readyApk.filePath);
        if (cachedExists) {
          return launchInstaller(readyApk.filePath);
        }
      } catch (e) {}
      readyApk = { version: '', filePath: '' };
    }

    const { downloadUrl, name, sizeBytes, sha256 } = release.asset;
    if (!isAllowedDownloadUrl(downloadUrl)) {
      setState({
        phase: 'downloadFailed',
        errorCode: 'E_INVALID_URL',
        errorMessage: 'Download URL is not allowed',
      });
      return { status: 'error', reason: 'E_INVALID_URL' };
    }

    downloadGeneration += 1;
    const myGeneration = downloadGeneration;
    downloadCancelled = false;
    clearPermissionListener();
    setState({
      phase: 'downloading',
      progress: 0,
      bytesWritten: 0,
      bytesTotal: sizeBytes || 0,
      errorCode: null,
      errorMessage: '',
      filePath: '',
    });

    let updatesDir;
    try {
      await cleanupOldApks('');
      if (myGeneration !== downloadGeneration || downloadCancelled) {
        return { status: 'cancelled' };
      }
      updatesDir = await native.getUpdatesDir();
      if (myGeneration !== downloadGeneration || downloadCancelled) {
        return { status: 'cancelled' };
      }
    } catch (e) {
      if (myGeneration !== downloadGeneration || downloadCancelled) {
        return { status: 'cancelled' };
      }
      setState({
        phase: 'downloadFailed',
        errorCode: (e && e.code) || 'E_DIR_CREATE_FAILED',
        errorMessage: (e && e.message) || '',
      });
      return { status: 'error', reason: 'E_DIR_CREATE_FAILED' };
    }

    const fileName = sanitizeApkFileName(name, release.version);
    const finalPath = `${updatesDir}/${fileName}`;
    const partPath = `${finalPath}.part`;
    await safeUnlink(partPath);
    await safeUnlink(finalPath);
    if (myGeneration !== downloadGeneration || downloadCancelled) {
      return { status: 'cancelled' };
    }

    try {
      const task = blobUtil
        .config({
          fileCache: false,
          path: partPath,
          overwrite: true,
        })
        .fetch('GET', downloadUrl, {
          'User-Agent': 'PxViewR-Android',
        });
      activeDownloadTask = task;

      if (typeof task.progress === 'function') {
        task.progress({ interval: 200 }, (receivedRaw, totalRaw) => {
          if (myGeneration !== downloadGeneration || downloadCancelled) {
            return;
          }
          const received = Number(receivedRaw) || 0;
          const total =
            Number(totalRaw) > 0 ? Number(totalRaw) : sizeBytes || 0;
          const progress =
            total > 0 ? Math.min(1, Math.max(0, received / total)) : 0;
          setState({
            bytesWritten: received,
            bytesTotal: total,
            progress,
          });
        });
      }

      const res = await task;
      if (myGeneration !== downloadGeneration) {
        return { status: 'cancelled' };
      }
      activeDownloadTask = null;

      if (downloadCancelled) {
        await safeUnlink(partPath);
        return { status: 'cancelled' };
      }

      const info = res && typeof res.info === 'function' ? res.info() : null;
      if (info && typeof info.status === 'number') {
        if (info.status < 200 || info.status >= 300) {
          await safeUnlink(partPath);
          setState({
            phase: 'downloadFailed',
            errorCode: `E_HTTP_${info.status}`,
            errorMessage: `HTTP ${info.status}`,
          });
          return { status: 'error', reason: `E_HTTP_${info.status}` };
        }
      }
      if (info && Array.isArray(info.redirects)) {
        const badRedirect = info.redirects.find(
          (redirectUrl) =>
            typeof redirectUrl === 'string' && !isAllowedDownloadUrl(redirectUrl),
        );
        if (badRedirect) {
          await safeUnlink(partPath);
          setState({
            phase: 'downloadFailed',
            errorCode: 'E_UNSAFE_REDIRECT',
            errorMessage: 'Blocked unsafe download redirect',
          });
          return { status: 'error', reason: 'E_UNSAFE_REDIRECT' };
        }
      }

      if (blobUtil.fs && typeof blobUtil.fs.stat === 'function') {
        const stat = await blobUtil.fs.stat(partPath);
        if (myGeneration !== downloadGeneration || downloadCancelled) {
          return { status: 'cancelled' };
        }
        const downloadedSize = Number(stat && stat.size) || 0;
        if (downloadedSize <= 0 || downloadedSize > MAX_APK_BYTES) {
          await safeUnlink(partPath);
          setState({
            phase: 'downloadFailed',
            errorCode: 'E_FILE_EMPTY',
            errorMessage: 'Downloaded file size is invalid',
          });
          return { status: 'error', reason: 'E_FILE_EMPTY' };
        }
      }

      if (blobUtil.fs && typeof blobUtil.fs.mv === 'function') {
        await blobUtil.fs.mv(partPath, finalPath);
      } else {
        throw new Error('File move API unavailable');
      }
    } catch (e) {
      if (myGeneration !== downloadGeneration) {
        return { status: 'cancelled' };
      }
      activeDownloadTask = null;
      await safeUnlink(partPath);
      if (downloadCancelled) {
        return { status: 'cancelled' };
      }
      setState({
        phase: 'downloadFailed',
        errorCode: (e && e.code) || 'E_DOWNLOAD_FAILED',
        errorMessage: (e && e.message) || '',
      });
      return { status: 'error', reason: 'E_DOWNLOAD_FAILED' };
    }

    if (myGeneration !== downloadGeneration || downloadCancelled) {
      return { status: 'cancelled' };
    }

    setState({ phase: 'verifying', progress: 1, filePath: finalPath });
    try {
      await native.verifyApk(finalPath, sha256 || '');
    } catch (e) {
      if (myGeneration !== downloadGeneration) {
        return { status: 'cancelled' };
      }
      await safeUnlink(finalPath);
      readyApk = { version: '', filePath: '' };
      setState({
        phase: 'downloadFailed',
        filePath: '',
        errorCode: (e && e.code) || 'E_VERIFY_FAILED',
        errorMessage: (e && e.message) || '',
      });
      return { status: 'error', reason: (e && e.code) || 'E_VERIFY_FAILED' };
    }

    if (myGeneration !== downloadGeneration || downloadCancelled) {
      return { status: 'cancelled' };
    }

    readyApk = { version: release.version, filePath: finalPath };
    return launchInstaller(finalPath);
  };

  const cancelDownload = async () => {
    downloadGeneration += 1;
    downloadCancelled = true;
    clearPermissionListener();
    const task = activeDownloadTask;
    activeDownloadTask = null;
    if (task && typeof task.cancel === 'function') {
      try {
        task.cancel();
      } catch (e) {}
    }
    if (state.release) {
      setState({
        phase: 'available',
        progress: 0,
        bytesWritten: 0,
        errorCode: null,
        errorMessage: '',
      });
    } else {
      setState({ ...INITIAL_SNAPSHOT, currentVersion: getCurrentVersion() });
    }
  };

  const openInstallPermissionAndWait = async () => {
    const native = getNativeModule();
    if (!native) {
      return { status: 'skipped' };
    }
    const targetPath = state.filePath || readyApk.filePath;
    if (!targetPath) {
      return { status: 'missing' };
    }
    clearPermissionListener();
    permissionSub = appState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        clearPermissionListener();
        launchInstaller(targetPath);
      }
    });
    try {
      await native.openUnknownSourcesSettings();
      return { status: 'opened' };
    } catch (e) {
      clearPermissionListener();
      setState({
        phase: 'downloadFailed',
        errorCode: (e && e.code) || 'E_OPEN_SETTINGS_FAILED',
        errorMessage: (e && e.message) || '',
      });
      return { status: 'error' };
    }
  };

  const dismissCurrentVersion = async () => {
    clearPermissionListener();
    if (state.release && state.release.version) {
      await savePersisted({ dismissedVersion: state.release.version });
    }
    setState({ ...INITIAL_SNAPSHOT, currentVersion: getCurrentVersion() });
  };

  const closeDialog = () => {
    clearPermissionListener();
    if (state.phase === 'downloading') {
      cancelDownload();
      return;
    }
    setState({ ...INITIAL_SNAPSHOT, currentVersion: getCurrentVersion() });
  };

  const openReleasePage = () => {
    const targetUrl =
      (state.release &&
        isAllowedReleasePageUrl(state.release.htmlUrl) &&
        state.release.htmlUrl) ||
      DEFAULT_RELEASE_PAGE_URL;
    openUrl(targetUrl);
  };

  const retryDownload = () => startDownload();

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => state,
    scheduleStartupCheck,
    disposeStartupTimer,
    cleanupOldApks,
    checkForUpdates,
    startDownload,
    cancelDownload,
    retryDownload,
    openInstallPermissionAndWait,
    openReleasePage,
    dismissCurrentVersion,
    closeDialog,
  };
}

export const appUpdater = createAppUpdater();

export default appUpdater;
