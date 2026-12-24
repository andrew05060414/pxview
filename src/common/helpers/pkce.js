import AsyncStorage from '@react-native-async-storage/async-storage';
import pkceChallenge from 'react-native-pkce-challenge';

const PKCE_STORAGE_KEY = '@pxview/pkce';

class PKCE {
  static generation = 0;

  static mutation = Promise.resolve();

  // Only cold-start code-only compatibility may restore disk state. After a
  // current-process mutation, a failed write/remove must not resurrect it.
  static allowPersisted = true;

  static getPKCE = async (expectedChallenge) => {
    const generation = this.generation;
    const check = (pkce) => {
      if (
        this.generation !== generation ||
        !pkce ||
        typeof pkce.codeVerifier !== 'string' ||
        !pkce.codeVerifier ||
        (expectedChallenge && pkce.codeChallenge !== expectedChallenge)
      ) {
        throw new Error('No matching PKCE attempt');
      }
      return { ...pkce };
    };
    await this.mutation;
    if (this.generation !== generation) {
      throw new Error('PKCE attempt changed');
    }
    if (this.pkce) return check(this.pkce);

    if (!this.allowPersisted) throw new Error('No pending PKCE attempt');
    const persistedPkce = await AsyncStorage.getItem(PKCE_STORAGE_KEY);
    if (!persistedPkce) throw new Error('No pending PKCE attempt');
    const snapshot = check(JSON.parse(persistedPkce));
    this.pkce = snapshot;
    return { ...snapshot };
  };

  static generatePKCE() {
    const generation = ++this.generation;
    this.allowPersisted = false;
    this.pkce = null;
    const task = this.mutation.then(async () => {
      const { codeChallenge, codeVerifier } = await Promise.resolve(
        pkceChallenge(),
      );
      if (generation !== this.generation) throw new Error('PKCE attempt changed');
      const pkce = { codeChallenge, codeVerifier };
      await AsyncStorage.setItem(PKCE_STORAGE_KEY, JSON.stringify(pkce));
      if (generation !== this.generation) throw new Error('PKCE attempt changed');
      this.pkce = pkce;
      return { ...pkce };
    });
    this.mutation = task.catch(() => {});
    return task;
  }

  static clearPKCE() {
    this.generation += 1;
    this.allowPersisted = false;
    this.pkce = null;
    const task = this.mutation.then(() => AsyncStorage.removeItem(PKCE_STORAGE_KEY));
    this.mutation = task.catch(() => {});
    return task;
  }
}

export default PKCE;
