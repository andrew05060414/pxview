// EXP-only measurement handoff; no marker is written without a fresh shell nonce.
import { useSyncExternalStore } from 'react';
import RNFetchBlob from 'react-native-blob-util';

let token = null;
let lastReport = null;
let pendingWrite = Promise.resolve();
const listeners = new Set();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getToken = () => token;

// Called by setupExpMockEnvironment, which already checks the EXP bundle id.
export const setExpHomeEndProbe = (target) => {
  const next = /^home_end@([a-z0-9]+)$/i.exec(String(target))?.[1] || null;
  if (token !== next) {
    token = next;
    lastReport = null;
    listeners.forEach((listener) => listener());
  }
};

export const useExpHomeEndProbe = () =>
  useSyncExternalStore(subscribe, getToken, getToken);

export const reportExpHomeEndProbe = (report) => {
  if (!token || report.token !== token) return;
  const value = JSON.stringify(report);
  if (value === lastReport) return;
  lastReport = value;
  pendingWrite = pendingWrite
    .then(() =>
      report.token === token && lastReport === value
        ? RNFetchBlob.fs.writeFile(
            `${RNFetchBlob.fs.dirs.CacheDir}/exp-home-end.json`,
            value,
            'utf8',
          )
        : undefined,
    )
    .catch(() => {
      if (lastReport === value) lastReport = null;
    });
};
