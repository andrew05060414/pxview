import RNFetchBlob from 'react-native-blob-util';
import { IllustList } from '../../src/components/IllustList';
import {
  reportExpHomeEndProbe,
  setExpHomeEndProbe,
} from '../../src/common/helpers/expHomeEndProbe';
import { navigateToTestScreen } from '../../src/common/helpers/expTestHarness';
import { SCREENS } from '../../src/common/constants';

jest.mock('react-native-bootsplash', () => ({
  hide: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../src/components/IllustItem', () => () => null);
jest.mock('../../src/components/Loader', () => () => null);
jest.mock('../../src/components/LoadFailedView', () => () => null);
jest.mock('../../src/components/EmptyStateView', () => () => null);
jest.mock('../../src/components/PagedFlatList', () => () => null);
jest.mock('../../src/components/FloatingTop', () => ({ TopInsetView: () => null }));

const items = Array.from({ length: 30 }, (_, i) => ({ id: 10001 + i }));
const propsFor = (token) => ({
  data: { items, loaded: true, nextUrl: null },
  expHomeEndProbe: token && { token, glass: true, safeBottom: 84 },
});
const scrollEvent = {
  nativeEvent: {
    contentOffset: { y: 1200 },
    contentSize: { height: 2000 },
    layoutMeasurement: { height: 800 },
  },
};

const drainWrites = async () => {
  // The writer serializes promises and may skip a superseded report.
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
};

const lastReport = () =>
  JSON.parse(RNFetchBlob.fs.writeFile.mock.calls.at(-1)[1]);

describe('EXP home-end measurement', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    setExpHomeEndProbe('home');
    await drainWrites();
    RNFetchBlob.fs.writeFile.mockReset();
    RNFetchBlob.fs.writeFile.mockResolvedValue(undefined);
  });
  afterEach(async () => {
    setExpHomeEndProbe('home');
    await drainWrites();
    jest.useRealTimers();
  });

  const mountProbe = (token) => {
    setExpHomeEndProbe('home_end@' + token);
    const component = new IllustList(propsFor(token));
    const scrollToOffset = jest.fn();
    const scrollToEnd = jest.fn();
    const viewport = { measureInWindow: jest.fn((cb) => cb(0, 0, 390, 800)) };
    const terminal = { measureInWindow: jest.fn((cb) => cb(0, 550, 180, 155)) };
    component.illustList = {
      scrollToOffset,
      getScrollResponder: () => ({ scrollToEnd }),
    };
    component.setExpViewport(viewport);
    component.setExpLastCell(terminal);
    component.componentDidMount();
    return { component, scrollToOffset, scrollToEnd, viewport, terminal };
  };

  it('routes only the nonce-suffixed home target to Recommended', () => {
    const navigate = jest.fn();
    navigateToTestScreen({ navigate }, 'HOME_END@nonce101');
    expect(navigate).toHaveBeenCalledWith(SCREENS.Main, { screen: SCREENS.Recommended });
  });

  it('requires a newly requested scroll, invalidates a retained inactive tab and restarts a new nonce', async () => {
    const { component, scrollToOffset, scrollToEnd } = mountProbe('one');
    expect(scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false });
    component.handleExpHomeEndScroll(scrollEvent);
    await drainWrites();
    expect(lastReport()).toEqual({ token: 'one' });
    jest.advanceTimersByTime(2000);
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
    component.handleExpHomeEndScroll(scrollEvent);
    await drainWrites();
    expect(lastReport()).toMatchObject({ token: 'one', lastId: 10030, scrollY: 1200 });

    let before = component.props;
    component.props = propsFor(null);
    component.componentDidUpdate(before);
    await drainWrites();
    expect(lastReport()).toEqual({ token: 'one' });

    before = component.props;
    setExpHomeEndProbe('home_end@two');
    component.props = propsFor('two');
    component.componentDidUpdate(before);
    expect(scrollToOffset).toHaveBeenCalledTimes(2);
    component.handleExpHomeEndScroll(scrollEvent);
    await drainWrites();
    expect(lastReport()).toEqual({ token: 'two' });
    jest.advanceTimersByTime(2000);
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
    component.handleExpHomeEndScroll(scrollEvent);
    await drainWrites();
    expect(lastReport()).toMatchObject({ token: 'two', lastId: 10030 });
    component.componentWillUnmount();
  });

  it('scrolls and measures again when the content grows after the scroll', async () => {
    const { component, scrollToEnd, terminal } = mountProbe('grown');
    component.handleExpHomeEndContentSize();
    expect(scrollToEnd).not.toHaveBeenCalled();
    jest.advanceTimersByTime(2000);
    component.handleExpHomeEndScroll(scrollEvent);
    // the inset of the tab bar of an iPad arrives late and moves the rows down
    terminal.measureInWindow.mockImplementation((cb) => cb(0, 611, 180, 155));
    component.handleExpHomeEndContentSize();
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
    await drainWrites();
    expect(lastReport().terminal.y).toBe(611);
    component.componentWillUnmount();
  });

  it('rejects an asynchronous geometry result after the viewport disappears', async () => {
    const { component, terminal } = mountProbe('late');
    jest.advanceTimersByTime(2000);
    let lateMeasure;
    terminal.measureInWindow.mockImplementationOnce((cb) => { lateMeasure = cb; });
    component.handleExpHomeEndScroll(scrollEvent);
    expect(lateMeasure).toBeDefined();
    component.setExpViewport(null);
    lateMeasure(0, 550, 180, 155);
    await drainWrites();
    expect(lastReport()).toEqual({ token: 'late' });
    component.componentWillUnmount();
  });

  it('does not publish a success that was superseded before a queued write started', async () => {
    setExpHomeEndProbe('home_end@writer');
    reportExpHomeEndProbe({ token: 'writer', lastId: 10030 });
    reportExpHomeEndProbe({ token: 'writer' });
    await drainWrites();
    expect(RNFetchBlob.fs.writeFile).toHaveBeenCalledTimes(1);
    expect(lastReport()).toEqual({ token: 'writer' });
    reportExpHomeEndProbe({ token: 'writer', lastId: 10030 });
    setExpHomeEndProbe('home_end@newwriter');
    reportExpHomeEndProbe({ token: 'newwriter' });
    await drainWrites();
    expect(RNFetchBlob.fs.writeFile).toHaveBeenCalledTimes(2);
    expect(lastReport()).toEqual({ token: 'newwriter' });
  });
});
