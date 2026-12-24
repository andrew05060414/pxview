// Test builds only (PX-3462). Logs what the native scroll view of React Native
// really reports, for a bare FlatList and for the reader of the app.
import 'react-native-gesture-handler';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AppRegistry,
  Dimensions,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider as PaperProvider } from 'react-native-paper';
import Commands from 'react-native/Libraries/Components/ScrollView/ScrollViewCommands';
import NovelViewer from './src/components/NovelViewer';
import BootSplash from 'react-native-bootsplash';

const start = Date.now();
const lines = [];
const log = (...args) => {
  const line = `${String(Date.now() - start).padStart(6)} ${args.join(' ')}`;
  if (Platform.OS === 'android') {
    // eslint-disable-next-line no-console
    console.log(`PROBE ${line}`);
  } else {
    lines.push(line);
  }
};
const flush = async () => {
  if (lines.length) {
    const body = lines.splice(0).join('\n');
    await fetch('http://localhost:8099/', { method: 'POST', body }).catch(
      () => {},
    );
  }
  setTimeout(flush, 200);
};
flush();

const at = (e) => Math.round(e.nativeEvent.contentOffset.y * 100) / 100;

const EVENTS = [
  'onScroll',
  'onScrollBeginDrag',
  'onScrollEndDrag',
  'onMomentumScrollBegin',
  'onMomentumScrollEnd',
  'onScrollToTop',
];
const watch = (name, props = {}, onEvent = () => {}) =>
  Object.fromEntries(
    EVENTS.map((event) => [
      event,
      (e) => {
        const { contentSize, layoutMeasurement } = e.nativeEvent;
        const max = Math.round(contentSize.height - layoutMeasurement.height);
        log(`  ${name}.${event} y=${at(e)} max=${max}`);
        if (props[event]) props[event](e);
        if (event === 'onScrollBeginDrag' && isAnswerHeld) {
          setTimeout(releaseAnswer, 100);
        }
        if (event === 'onScrollBeginDrag' && isHeld && isInDrag) {
          setTimeout(() => {
            log('# release400 during the drag');
            release(400);
          }, 200);
        }
        if (
          event === 'onScrollEndDrag' &&
          isHeld &&
          !isInDrag &&
          Platform.OS === 'android'
        ) {
          setTimeout(() => {
            log('# release64');
            release(64);
          }, 900);
        }
        onEvent(event, e);
      },
    ]),
  );

// The list of the reader, with its own handlers.
const runtime = require('react/jsx-runtime');

['jsx', 'jsxs'].forEach((key) => {
  const create = runtime[key];
  runtime[key] = (type, props, ...rest) =>
    create(
      type,
      type === FlatList && props.CellRendererComponent
        ? { ...props, ...watch('reader', props) }
        : props,
      ...rest,
    );
});

// Holds every scroll command back, in order, until they are released.
const { scrollTo } = Commands;
let isHeld = false;
let isInDrag = false;
let held = [];
// Only holds the fence of the reader back, whose first command is for its list.
let isAnswerHeld = false;
let readerList = null;
let answers = [];
// As if the UI thread was busy: the reader tries again meanwhile.
let busy = null;
const holdAnswer = (busyFor = 0) => {
  isAnswerHeld = true;
  busy = busyFor ? [] : null;
  if (busyFor) {
    setTimeout(() => {
      log(`  ${busy.length} commands run now`);
      busy.splice(0).forEach((args) => scrollTo(...args));
      busy = null;
    }, busyFor);
  }
  readerList = null;
  answers = [];
};
const releaseAnswer = () => {
  isAnswerHeld = false;
  log(`# release answer, ${answers.length} asked`);
  answers.splice(0).forEach((args) => scrollTo(...args));
};
Commands.scrollTo = (ref, x, y, animated) => {
  if (isAnswerHeld) {
    readerList = readerList || ref;
    if (ref === readerList) {
      log(`  reader command ${y}`);
      if (busy) {
        busy.push([ref, x, y, animated]);
      } else {
        scrollTo(ref, x, y, animated);
      }
    } else {
      log('  reader asks');
      answers.push([ref, x, y, animated]);
    }
  } else if (isHeld) {
    held.push([ref, x, y, animated]);
  } else {
    scrollTo(ref, x, y, animated);
  }
};
const release = (...extra) => {
  isHeld = false;
  const [list] = held[0] || [];
  const count = held.map(([ref]) => ref === list).lastIndexOf(true) + 1;
  // One old command is enough, and Android leaves out the events of the others.
  const old = extra.length ? [] : held.slice(0, count);
  const newer = held.slice(count);
  held = [];
  log(`  ${old.length} old ones, then ${extra}, then ${newer.length} newer`);
  [...old, ...extra.map((y) => [list, 0, y, false]), ...newer].forEach((args) =>
    scrollTo(...args),
  );
};

// All commands share one queue of the UI thread, so the scroll event of this
// view tells that every command sent before has run.
const Fence = ({ apiRef }) => {
  const ref = useRef();
  const offset = useRef(0);
  apiRef.current = () => {
    offset.current = (offset.current + 10) % 100;
    log(`  fence ${offset.current} sent`);
    ref.current.scrollTo({ y: offset.current, animated: false });
  };
  return (
    <ScrollView
      ref={ref}
      style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
      scrollsToTop={false}
      onScroll={(e) => log(`  FENCE y=${at(e)}`)}
    >
      <View style={{ width: 1, height: 200 }} />
    </ScrollView>
  );
};

const Heavy = ({ count }) => (
  <View
    style={{ position: 'absolute', height: 1, width: 1, overflow: 'hidden' }}
  >
    {Array.from({ length: count }, (_, i) => (
      <View key={i} style={{ borderWidth: 1, borderRadius: 3 }}>
        <Text>{`row ${i} 文字`}</Text>
      </View>
    ))}
  </View>
);

const api = { current: {} };

const Bare = ({ name }) => {
  const list = useRef();
  const fence = useRef();
  const afterCommit = useRef(null);
  const interrupt = useRef(null);
  const [state, setState] = useState({
    extra: name === 'long' ? 9000 : 400,
    heavy: 0,
    height: 0,
  });
  useLayoutEffect(() => {
    const run = afterCommit.current;
    afterCommit.current = null;
    if (run) run();
  });
  const send = (...offsets) => {
    offsets.forEach((offset) => {
      log(`  command ${offset} sent`);
      list.current.scrollToOffset({ offset, animated: false });
    });
    fence.current();
  };
  // The list still has its old height when the command gets there.
  const grow = (extra) => {
    setState((old) => ({ ...old, extra }));
    setTimeout(() => {
      log('  grows');
      afterCommit.current = () => send(300);
      setState((old) => ({ ...old, extra: 400 }));
    }, 700);
  };
  api.current = {
    command: () => send(200),
    same: () => send(200),
    animated: () => {
      list.current.scrollToOffset({ offset: 20, animated: true });
      fence.current();
    },
    // The UI thread has many new views to mount, and then the commands.
    late: () => {
      afterCommit.current = () => send(64, 300);
      setState((old) => ({ ...old, heavy: old.heavy + 1500 }));
    },
    clamp: () => grow(64),
    clamp0: () => grow(-100),
    // A command that arrives while the list is on its way to the top.
    interrupt: () => {
      interrupt.current = () => send(150);
    },
  };
  const { height, extra, heavy } = state;
  return (
    <View
      style={{ flex: 1 }}
      onLayout={(e) => {
        const { layout } = e.nativeEvent;
        setState((old) => ({ ...old, height: layout.height }));
      }}
    >
      {height > 0 && (
        <FlatList
          ref={list}
          data={[0, 1, 2, 3]}
          keyExtractor={String}
          extraData={state}
          renderItem={({ item }) => (
            <View
              style={{
                height: (height + extra) / 4,
                backgroundColor: item % 2 ? '#cde' : '#edc',
              }}
            />
          )}
          scrollEventThrottle={64}
          {...watch(name, {}, (event) => {
            const run = interrupt.current;
            if (event === 'onScroll' && run) {
              interrupt.current = null;
              run();
            }
          })}
        />
      )}
      <Fence apiRef={fence} />
      <Heavy count={heavy} />
    </View>
  );
};

const makeText = (length) => {
  const rows = [];
  for (let total = 0; total < length; ) {
    const line = `${rows.length}`.padEnd(rows.length % 3 ? 60 : 15, '文');
    rows.push(line);
    total += line.length + 1;
  }
  return rows.join('\n');
};

const Reader = ({ items, position, viewerRef }) => {
  const [openPosition] = useState({ index: 0, ...position });
  const [index, setIndex] = useState(0);
  return (
    <NovelViewer
      ref={viewerRef}
      novelId={1}
      items={items}
      index={index}
      openPosition={openPosition}
      onIndexChange={setIndex}
      onPositionChange={(i, { block, offset }) =>
        log(`  SAVE page=${i} block=${block} offset=${offset}`)
      }
      onPressPageLink={() => {}}
      fontSize={16}
      lineHeight={1.5}
      i18n={{}}
    />
  );
};

// Asks the fence of the real reader, and scrolls another view next to it. A
// reply has to come after the last scroll event of the commands before it.
const Fences = () => {
  const viewer = useRef();
  const box = useRef();
  const afterCommit = useRef(null);
  const got = useRef([]);
  const [{ id, height, size }, setBox] = useState({
    id: 0,
    height: 1000,
    size: 100,
  });
  useLayoutEffect(() => {
    const run = afterCommit.current;
    afterCommit.current = null;
    if (run) run();
  });
  useEffect(() => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const blockJs = (ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end);
    };
    const move = (y) => box.current.scrollTo({ y, animated: false });
    const commit = (change, run) => {
      afterCommit.current = run;
      setBox((old) => ({ ...old, ...change }));
    };
    const start = async () => {
      await wait(1500);
      const { fenceRef } = viewer.current;
      if (!fenceRef) {
        log('  RESULT there is no fence');
        return;
      }
      const ask = (name) =>
        fenceRef.current.afterCommands(() => got.current.push(name));
      const steps = {
        // Events of both views pile up while JS is busy.
        coalesce: () => {
          ask('A');
          move(64);
          ask('B');
          blockJs(500);
        },
        many: () => {
          for (let i = 0; i < 12; i += 1) {
            ask(`${i}`);
            move(20 + i * 8);
          }
          ask('last');
          blockJs(500);
        },
        // The commands are sent before the native view is there.
        mount: () =>
          commit({ id: Math.random() }, () => {
            move(64);
            ask('A');
          }),
        // The view is there, but its content has no size yet.
        layout: async () => {
          commit({ id: Math.random(), height: 0 }, null);
          await wait(500);
          got.current = [];
          commit({ height: 1000 }, () => {
            move(64);
            ask('A');
          });
        },
      };
      // Does Android keep a command until the view is laid out again, and does
      // a newer command to where the view is replace it?
      const keep = async (name, isReplaced) => {
        commit({ id: Math.random(), height: 0 }, null);
        await wait(500);
        got.current = [];
        move(64);
        await wait(300);
        commit({ height: 1000 }, null);
        await wait(500);
        got.current.push('content');
        if (isReplaced) move(0);
        await wait(300);
        commit({ size: 90 }, null);
        await wait(500);
        got.current.push('resized');
        commit({ size: 100 }, null);
        await wait(300);
        log(`  RESULT ${name}: ${got.current.join(' ')}`);
      };
      await keep('kept', false);
      await keep('replaced', true);
      for (let round = 0; round < 5; round += 1) {
        for (const name of Object.keys(steps)) {
          commit({ id: Math.random(), height: 1000 }, null);
          await wait(500);
          got.current = [];
          await steps[name]();
          await wait(1200);
          const order = got.current;
          const lastBox = order.findLastIndex((entry) => entry[0] === 'y');
          const verdict =
            lastBox < 0 ? 'NO SCROLL' : lastBox < order.length - 1 ? 'ok' : 'EARLY';
          log(`  RESULT ${name} ${verdict}: ${order.join(' ')}`);
        }
      }
      log('  RESULT end');
    };
    start();
  }, []);
  return (
    <View style={{ flex: 1 }}>
      <Reader items={[makeText(1100)]} viewerRef={viewer} />
      <ScrollView
        key={id}
        ref={box}
        style={{ height: size, flexGrow: 0, backgroundColor: '#cde' }}
        onScroll={(e) => got.current.push(`y${Math.round(at(e))}`)}
      >
        <View style={{ height, width: 50, backgroundColor: '#edc' }} />
      </ScrollView>
    </View>
  );
};

const SCENES = {
  fences: () => <Fences />,
  short: () => <Bare name="short" />,
  long: () => <Bare name="long" />,
  // No command to go to the saved place arrives until it is released.
  readerShort: () => (
    <Reader items={[makeText(1100)]} position={{ block: 0, offset: 0.1 }} />
  ),
  readerShortAgain: () => (
    <Reader items={[makeText(1100)]} position={{ block: 0, offset: 0.1 }} />
  ),
  readerLong: () => (
    <Reader items={[makeText(20000)]} position={{ block: 8, offset: 0.4 }} />
  ),
  readerLongAgain: () => (
    <Reader items={[makeText(20000)]} position={{ block: 8, offset: 0.4 }} />
  ),
  readerPages: () => (
    <Reader
      items={[makeText(9000), makeText(9000), makeText(9000)]}
      position={{ block: 0, offset: 0 }}
    />
  ),
};
const COMMANDS = [
  'command',
  'same',
  'late',
  'clamp',
  'clamp0',
  'animated',
  'interrupt',
];

const Button = ({ name, onPress }) => (
  <Pressable
    testID={name}
    accessibilityLabel={name}
    onPress={() => {
      log(`# ${name}`);
      onPress();
    }}
    style={{ padding: 5, margin: 1, backgroundColor: '#999' }}
  >
    <Text style={{ fontSize: 9 }}>{name}</Text>
  </Pressable>
);

const Probe = () => {
  const [scene, setScene] = useState(null);
  useEffect(() => {
    BootSplash.hide().catch(() => {});
    Dimensions.addEventListener('change', ({ window }) =>
      log(`window ${window.width > window.height ? 'wide' : 'tall'}`),
    );
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    // Without taps; adb only adds swipes afterwards.
    const steps = [
      ...['short', ...COMMANDS.slice(0, 6), 'long', 'command', 'late'],
      'fences',
    ];
    const next = () => {
      const step = steps.shift();
      if (step) {
        log(`# ${step}`);
        if (SCENES[step]) setScene(step);
        else api.current[step]();
        setTimeout(next, step === 'fences' ? 60000 : 2000);
        return;
      }
      setScene('long');
      setTimeout(() => log('# swipe 1'), 1500);
      setTimeout(() => {
        log('# readerShort');
        isHeld = true;
        setScene('readerShort');
        setTimeout(() => log('# swipe 2'), 6500);
        setTimeout(() => {
          log('# readerShort, untouched');
          held = [];
          isHeld = true;
          setScene('readerShortAgain');
          setTimeout(() => {
            log('# release0');
            release(0);
          }, 8500);
        }, 20000);
        setTimeout(() => {
          log('# readerShort, command during the drag');
          held = [];
          isHeld = true;
          isInDrag = true;
          setScene('readerShort');
          setTimeout(() => log('# swipe 3'), 6500);
          setTimeout(() => log('# swipe 4'), 13500);
          setTimeout(() => {
            isHeld = false;
            isInDrag = false;
            held = [];
            holdAnswer();
            log('# readerLong, answer during the drag');
            setScene('readerLong');
            setTimeout(() => log('# swipe 5'), 4000);
          }, 25000);
          setTimeout(() => {
            holdAnswer(1500);
            log('# readerLong, answer during the fling');
            setScene('readerLongAgain');
            setTimeout(() => log('# swipe 6'), 4000);
          }, 37000);
          setTimeout(() => {
            isAnswerHeld = false;
            log('# landscape');
            setScene('readerPages');
          }, 49000);
        }, 32000);
      }, 13500);
    };
    setTimeout(next, 1000);
  }, []);
  const Scene = SCENES[scene];
  return (
    <SafeAreaProvider>
      <PaperProvider>
        <View style={{ flex: 1, backgroundColor: '#fff' }}>
          <View style={{ flex: 1 }}>{Scene && <Scene key={scene} />}</View>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              paddingBottom: 30,
              paddingHorizontal: 20,
            }}
          >
            {Object.keys(SCENES).map((name) => (
              <Button
                key={name}
                name={name}
                onPress={() => {
                  held = [];
                  isHeld = /^reader(Short|Long)/.test(name);
                  isInDrag = false;
                  setScene(name);
                }}
              />
            ))}
            {COMMANDS.map((name) => (
              <Button
                key={name}
                name={name}
                onPress={() => api.current[name]()}
              />
            ))}
            <Button name="release" onPress={() => release()} />
            <Button name="release64" onPress={() => release(64)} />
            <Button name="release0" onPress={() => release(0)} />
            <Button
              name="inDrag"
              onPress={() => {
                isInDrag = true;
              }}
            />
          </View>
        </View>
      </PaperProvider>
    </SafeAreaProvider>
  );
};

AppRegistry.registerComponent('PxViewR', () => Probe);
log('started', Platform.OS, Platform.Version);
