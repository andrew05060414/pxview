// Runtime-only provenance of an entity read. A mutation confirmation advances
// the revision, so every read already in flight has an older revision.
export const getEntityRequestContext = (state) => ({
  epoch: state?.entities?.flagSync?.epoch ?? 0,
  revision: state?.entities?.flagSync?.revision ?? 0,
});

export const withEntityRequest = (request, action) => ({
  ...action,
  meta: { ...action.meta, entityRequest: request },
});
