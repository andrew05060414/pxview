// Test builds only. Executes commands of verify/drive.py inside the running app,
// against the app's own reporter, storage, keychain and network stack.
import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { reporter } from './src/common/helpers/pxviewEvents';

const base = Platform.select({
  android: 'https://10.0.2.2:18443',
  ios: 'https://localhost:18443',
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ops = {
  idle: () => sleep(200),
  hasTransport: () => !!NativeModules.PXEventTransport,
  // JSON has no undefined; null stands for an argument that was left out.
  configure: async (enabled, url, secret) => {
    await reporter.configure(
      enabled,
      url,
      secret === null ? undefined : secret,
    );
    return 'saved';
  },
  enqueue: (event) => {
    reporter.enqueue(event);
    return 'queued';
  },
  retry: () => {
    reporter.retry();
    return 'retried';
  },
  snapshot: () => reporter.snapshot(),
  stored: async () =>
    JSON.parse(await AsyncStorage.getItem('pxview.events.v1')),
  slot: async (service) => {
    const saved = await Keychain.getGenericPassword({ service });
    return saved
      ? { username: saved.username, password: saved.password }
      : null;
  },
  fetch: async (url, options) => {
    const response = await fetch(url, options);
    return { status: response.status, body: await response.text() };
  },
};

(async () => {
  for (;;) {
    try {
      const next = await fetch(`${base}/next?t=${Date.now()}`, {
        credentials: 'omit',
      });
      const command = await next.json();
      let answer;
      try {
        answer = { value: await ops[command.op](...command.args) };
      } catch (error) {
        answer = { error: String(error.message) };
      }
      if (command.id) {
        await fetch(`${base}/result`, {
          method: 'POST',
          credentials: 'omit',
          body: JSON.stringify({ id: command.id, ...answer }),
        });
      }
    } catch (error) {
      await sleep(500);
    }
  }
})();
