// The original service is slot 0 so existing HTTP/HTTPS credentials can
// still be recovered by the configuration that originally saved them.
const services = ['pxview.events.token', 'pxview.events.token.alternate'];

const options = (slot = 0) => {
  if (slot !== 0 && slot !== 1) throw new Error('Invalid PXRead token slot');
  return { service: services[slot] };
};

export function eventCredentials(keychain) {
  return {
    async read(endpoint, slot) {
      const value = await keychain.getGenericPassword(options(slot));
      if (!value || value.username !== endpoint)
        throw new Error('Missing PXRead token');
      return value.password;
    },
    async write(endpoint, token, slot) {
      if (!(await keychain.setGenericPassword(endpoint, token, options(slot))))
        throw new Error('Cannot store PXRead token');
    },
    retire: (slot) => keychain.resetGenericPassword(options(slot)),
    clear: () =>
      Promise.all(
        services.map((_, i) => keychain.resetGenericPassword(options(i))),
      ),
  };
}
