import { NativeModules } from 'react-native';
import { createReporter } from '../../src/common/helpers/pxviewEvents';

const endpoint = 'https://reader.test';
const event = { type: 'bookmark_novel', item_id: 17 };
const settle = () => jest.advanceTimersByTimeAsync(0);

function setup() {
  const calls = [];
  let raw = JSON.stringify({
    endpoint,
    enabled: true,
    hasToken: true,
    redirected: true,
    queue: [{ event, attempts: 5, rejections: 5, due: 0 }],
  });
  const reporter = createReporter();
  NativeModules.PXEventTransport = {
    post: jest.fn(
      (url, token) =>
        new Promise((resolve) => {
          calls.push({ url, token, resolve });
        }),
    ),
    // A cancellation can race a response already received by the platform.
    cancel: jest.fn(),
  };
  const events = { addEventListener() {} };
  reporter.start(
    {
      getItem: async () => raw,
      setItem: async (_, value) => {
        raw = value;
      },
    },
    { read: async () => 'old-fixture', write: async () => {} },
    events,
    events,
  );
  return { reporter, calls };
}
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  delete NativeModules.PXEventTransport;
  jest.useRealTimers();
});

it.each([401, 307, 0])(
  'ignores stale %i on credential rotation and sends with a fresh budget',
  async (status) => {
    const { reporter, calls } = setup();
    await settle();
    await reporter.configure(true, endpoint, 'new-fixture');
    expect(reporter.snapshot().queue[0]).toMatchObject({
      attempts: 0,
      rejections: 0,
    });
    calls[0].resolve(status);
    await settle();
    expect(calls.map((c) => c.token)).toEqual(['old-fixture', 'new-fixture']);
    expect(reporter.snapshot().queue[0]).toMatchObject({
      attempts: 0,
      rejections: 0,
    });
    expect(reporter.snapshot().redirected).toBe(false);
    calls[1].resolve(503);
    await settle();
    expect(reporter.snapshot().queue[0]).toMatchObject({
      attempts: 1,
      rejections: 1,
    });
  },
);

it('accepts a late success for the exact event and unchanged destination after rotation', async () => {
  const { reporter, calls } = setup();
  await settle();
  await reporter.configure(true, endpoint, 'new-fixture');
  calls[0].resolve(204);
  await settle();
  expect(calls).toHaveLength(1);
  expect(reporter.snapshot().queue).toEqual([]);
});

it('never uses an old destination acknowledgement to dequeue the migrated event', async () => {
  const { reporter, calls } = setup();
  await settle();
  await reporter.configure(true, endpoint + '/new-base');
  calls[0].resolve(204);
  await settle();
  expect(calls).toHaveLength(2);
  expect(calls[1].url).toBe(endpoint + '/new-base/api/events/pxview');
  expect(reporter.snapshot().queue[0].event).toEqual(event);
  calls[1].resolve(200);
  await settle();
  expect(reporter.snapshot().queue).toEqual([]);
});
