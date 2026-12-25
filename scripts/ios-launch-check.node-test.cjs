'use strict';

// Runs ios-launch-check.sh against a fake simctl, so that it can be checked
// without a Mac.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { text } = require('node:stream/consumers');
const { pickSimulator, summarizeCrash, checkHomeEnd } = require('./ios-launch-check');

const runtime = (version, names, isAvailable = true) => ({
  name: `iOS ${version}`,
  identifier: `com.apple.CoreSimulator.SimRuntime.iOS-${version.replace(
    '.',
    '-',
  )}`,
  version,
  isAvailable,
  supportedDeviceTypes: names.map((name) => ({
    name,
    identifier: `type.${name.replace(/ /g, '-')}`,
  })),
});
const watch = {
  name: 'watchOS 11.5',
  identifier: 'com.apple.CoreSimulator.SimRuntime.watchOS-11-5',
  version: '11.5',
  isAvailable: true,
  supportedDeviceTypes: [{ name: 'Apple Watch', identifier: 'type.watch' }],
};
const IOS_18 = 'com.apple.CoreSimulator.SimRuntime.iOS-18-5';
const IOS_26 = 'com.apple.CoreSimulator.SimRuntime.iOS-26-2';

const crashReport = [
  JSON.stringify({ app_name: 'PxViewR' }),
  JSON.stringify({
    exception: { type: 'EXC_CRASH', signal: 'SIGABRT' },
    exceptionReason: { name: 'Unhandled JS Exception: boom' },
    faultingThread: 0,
    threads: [{ frames: [{ imageIndex: 0, symbol: 'abort' }] }],
    usedImages: [{ name: 'libsystem_c.dylib' }],
  }),
].join('\n');

test('picks the newest iPhone with a Dynamic Island on the runtime of the SDK', () => {
  const phones = ['iPhone SE (3rd generation)', 'iPhone 14', 'iPhone 16'];
  const runtimes = [
    watch,
    runtime('26.2', ['iPhone 17 Pro']),
    runtime('18.4', [...phones, 'iPhone 16 Pro']),
    runtime('18.5', ['iPad Pro', ...phones, 'iPhone 16 Pro', 'iPhone 16e']),
  ];

  assert.equal(
    pickSimulator({ runtimes }, '18.5'),
    `type.iPhone-16-Pro ${IOS_18}`,
  );
  assert.equal(
    pickSimulator({ runtimes }, '18.6'),
    `type.iPhone-16-Pro ${IOS_18}`,
  );
  assert.equal(
    pickSimulator({ runtimes }, '27.0'),
    `type.iPhone-17-Pro ${IOS_26}`,
  );
  assert.equal(
    pickSimulator({ runtimes }, '18.5', 'iPhone 14'),
    `type.iPhone-14 ${IOS_18}`,
  );
});

test('prefers an older runtime to an iPhone with two displays', () => {
  const runtimes = [
    runtime('27.1', ['iPhone Duo']),
    runtime('26.2', ['iPhone 17', 'iPhone 17 Pro']),
  ];
  assert.equal(
    pickSimulator({ runtimes }, '27.1'),
    `type.iPhone-17-Pro ${IOS_26}`,
  );
});

test('falls back to any iPhone, and reports when there is none', () => {
  assert.equal(
    pickSimulator({ runtimes: [runtime('18.5', ['iPhone Air'])] }, '26.0'),
    `type.iPhone-Air ${IOS_18}`,
  );
  assert.equal(
    pickSimulator(
      { runtimes: [watch, runtime('18.5', ['iPhone 16'], false)] },
      '18.5',
    ),
    null,
  );
});

test('names the reason of a crash', () => {
  const summary = summarizeCrash(crashReport);
  assert.match(summary, /EXC_CRASH SIGABRT/);
  assert.match(summary, /Unhandled JS Exception: boom/);
  assert.match(summary, /libsystem_c\.dylib {2}abort/);
});

const validHomeEnd = {
  token: 'probe1', itemCount: 30, lastId: 10030, glass: true,
  safeBottom: 84, scrollY: 1200, contentHeight: 2000, layoutHeight: 800,
  viewport: { x: 0, y: 0, width: 390, height: 800 },
  terminal: { x: 0, y: 550, width: 180, height: 155 },
};

test('home_end proof requires a current nonce, actual last item, scrolling and a complete visible rectangle', () => {
  assert.equal(checkHomeEnd(validHomeEnd, 'probe1'), null);
  assert.equal(checkHomeEnd({ ...validHomeEnd, glass: false, safeBottom: 0 }, 'probe1'), null);
  assert.match(checkHomeEnd(validHomeEnd, 'probe2'), /stale/);
  const invalid = [
    { token: undefined }, { itemCount: 29 }, { lastId: 10029 },
    { scrollY: 0 }, { contentHeight: 800 }, { layoutHeight: 700 },
    { safeBottom: 0 }, { safeBottom: NaN }, { glass: undefined },
    { terminal: { ...validHomeEnd.terminal, width: 0 } },
    { terminal: { ...validHomeEnd.terminal, x: -20 } },
    { terminal: { ...validHomeEnd.terminal, y: -20 } },
    { terminal: { ...validHomeEnd.terminal, y: 600 } },
    { terminal: { ...validHomeEnd.terminal, x: 280 } },
  ];
  for (const change of invalid) assert.ok(checkHomeEnd({ ...validHomeEnd, ...change }, 'probe1'), JSON.stringify(change));
  assert.match(checkHomeEnd(null, 'probe1'), /missing/);
});

test('home_end enforces landscape viewport geometry when required', () => {
  const portraitIpad = {
    token: 'probe1', itemCount: 30, lastId: 10030, glass: true,
    safeBottom: 20, scrollY: 800, contentHeight: 2000, layoutHeight: 1200,
    viewport: { x: 0, y: 0, width: 834, height: 1200 },
    terminal: { x: 0, y: 900, width: 180, height: 155 },
  };
  const landscapeIpad = {
    token: 'probe1', itemCount: 30, lastId: 10030, glass: true,
    safeBottom: 20, scrollY: 801, contentHeight: 1635, layoutHeight: 834,
    viewport: { x: 0, y: 0, width: 1210, height: 834 },
    terminal: { x: 968, y: 572, width: 241, height: 242 },
  };
  const squareIpad = {
    ...landscapeIpad,
    layoutHeight: 834,
    viewport: { x: 0, y: 0, width: 834, height: 834 },
  };

  assert.equal(checkHomeEnd(portraitIpad, 'probe1'), null);
  assert.match(
    checkHomeEnd(portraitIpad, 'probe1', { requireLandscape: true }),
    /not landscape/,
  );
  assert.match(
    checkHomeEnd(squareIpad, 'probe1', { requireLandscape: true }),
    /not landscape/,
  );
  assert.equal(
    checkHomeEnd(landscapeIpad, 'probe1', { requireLandscape: true }),
    null,
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pxview-home-end-cli-'));
  try {
    const helper = path.join(__dirname, 'ios-launch-check.js');
    const portraitFile = path.join(dir, 'portrait.json');
    const landscapeFile = path.join(dir, 'landscape.json');
    fs.writeFileSync(portraitFile, JSON.stringify(portraitIpad));
    fs.writeFileSync(landscapeFile, JSON.stringify(landscapeIpad));

    const portraitRun = spawnSync(
      process.execPath,
      [helper, 'check-home-end', portraitFile, 'probe1', '--landscape'],
      { encoding: 'utf8' },
    );
    assert.equal(portraitRun.status, 1);
    assert.match(portraitRun.stderr, /not landscape/);

    const landscapeRun = spawnSync(
      process.execPath,
      [helper, 'check-home-end', landscapeFile, 'probe1', '--landscape'],
      { encoding: 'utf8' },
    );
    assert.equal(landscapeRun.status, 0);
    assert.match(landscapeRun.stdout, /last item 10030 visible;/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an explicit iPad override still selects the iPad; default remains iPhone', () => {
  const runtimes = [runtime('18.5', ['iPhone 16 Pro', 'iPad Pro'])];
  assert.equal(pickSimulator({ runtimes }, '18.5', 'iPad Pro'), `type.iPad-Pro ${IOS_18}`);
  assert.equal(pickSimulator({ runtimes }, '18.5'), `type.iPhone-16-Pro ${IOS_18}`);
});

test('"iPad" is the newest iPad, first a Pro with 11 inches', () => {
  const pads = ['iPad (A16)', 'iPad Pro 13-inch (M5)', 'iPad mini (A17 Pro)'];
  const pick = (names) =>
    pickSimulator({ runtimes: [runtime('26.2', names)] }, '26.2', 'iPad');

  assert.equal(
    pick(['iPhone 17', ...pads, 'iPad Pro 11-inch (M4)', 'iPad Pro 11-inch (M5)']),
    `type.iPad-Pro-11-inch-(M5) ${IOS_26}`,
  );
  assert.equal(pick(pads), `type.iPad-Pro-13-inch-(M5) ${IOS_26}`);
  assert.equal(pick(['iPhone 17']), null);
});

const FAKE_XCRUN = `#!/bin/sh
# prints its pid; waits for it, else it could stay as a zombie when it dies
start_app() {
  sleep 20 >/dev/null 2>&1 &
  echo $!
  exec >/dev/null 2>&1
  wait
}
shown_screen="$FAKE_DIR/container/Library/Caches/exp-shown-screen.txt"
home_end_file="$FAKE_DIR/container/Library/Caches/exp-home-end.json"
echo "$*" >>"$FAKE_DIR/calls.txt"
[ "$1" = --sdk ] && { echo 18.5; exit; }
case "$2" in
  list) cat "$FAKE_DIR/simulators.json" ;;
  create) echo FAKE-UDID ;;
  get_app_container) echo "$FAKE_DIR/container" ;;
  spawn) echo "PxViewR: some error" ;;
  io)
    name="$(basename "$6" .png)"
    case " $FAKE_SCREENSHOTS " in
      *" $name:error "*) echo partial >"$6"; echo "no display" >&2; exit 1 ;;
      *" $name:empty "*) : >"$6"; exit ;;
      *" $name:missing "*) exit ;;
      *" $name:directory "*) mkdir -p "$6"; exit ;;
      *" $name:error-once "*)
        [ -e "$FAKE_DIR/failed" ] || { touch "$FAKE_DIR/failed"; exit 1; } ;;
      *" $name:app-dies "*) kill -9 "$(cat "$FAKE_DIR/pid")" ;;
      *" $name:app-leaves "*) printf Main/Recommended >"$shown_screen" ;;
    esac
    if [ -n "$FAKE_BLANK" ]; then echo blank; else cat "$FAKE_DIR/launches.txt"; fi >"$6"
    ;;
  launch)
    echo x >>"$FAKE_DIR/launches.txt"
    screen="\${7:-login}"
    probe_nonce=""
    case "$screen" in
      home_end@*) probe_nonce="\${screen#*@}"; screen=home_end ;;
    esac
    [ "$5" = com.utopia.pxviewr ] && screen=app
    if [ "$screen" = "$FAKE_CRASH" ]; then
      true &
      pid=$!
      cp "$FAKE_DIR/crash.ips" "$HOME/Library/Logs/DiagnosticReports/PxViewR-1.ips"
    else
      pid="$(start_app &)"
    fi
    echo "$pid" >"$FAKE_DIR/pid"
    # simctl fails the first time, although the app opens the screen
    if [ "$screen" = "$FAKE_FAILED_LAUNCH" ] && mkdir "$FAKE_DIR/failed-launch" 2>/dev/null; then
      FAKE_STUCK=none
    else
      echo "$5: $pid"
    fi
    case "$screen" in
      "$FAKE_STUCK") exit ;;
      login) route=Auth ;;
      home | home_end) route=Main/Recommended ;;
      trending) route=Main/Trending ;;
      ranking_preview) route=Main/RankingPreview ;;
      new_works) route=Main/NewWorks ;;
      my_page) route=Main/MyPageTab ;;
      search) route=SearchResult ;;
      novel_detail) route=NovelDetail ;;
      novel_reader) route=NovelReader ;;
      images_viewer) route=ImagesViewer ;;
      detail | detail_end) route=Detail ;;
      ranking_end | ranking_dark) route=Ranking ;;
      settings_dark) route=Settings ;;
      search_settings) route=TrendingSearchSettings ;;
      *) route="$(printf %s "$screen" | cut -c 1 | tr a-z A-Z)$(printf %s "$screen" | cut -c 2-)" ;;
    esac
    [ "$screen" = app ] || printf %s "$route" >"$shown_screen"
    if [ "$screen" = home_end ] && [ -n "$probe_nonce" ]; then
      last_id=10030
      scroll_y=1200
      content_height=2000
      layout_height=800
      safe_bottom=84
      viewport_w=390
      viewport_h=800
      terminal_x=0
      terminal_y=550
      terminal_w=180
      terminal_h=155
      if [ -n "\${PXVIEW_IOS_LANDSCAPE:-}" ]; then
        scroll_y=801
        content_height=1635
        layout_height=834
        safe_bottom=20
        viewport_w=1210
        viewport_h=834
        terminal_x=968
        terminal_y=572
        terminal_w=241
        terminal_h=242
      fi
      case "$FAKE_HOME_END" in
        missing) exit ;;
        malformed) printf '{' >"$home_end_file"; exit ;;
        stale) probe_nonce=wrong ;;
        clipped) terminal_y=600 ;;
        wrong-item) last_id=10029 ;;
        no-scroll) scroll_y=0 ;;
        portrait)
          scroll_y=800
          content_height=2000
          layout_height=1200
          safe_bottom=20
          viewport_w=834
          viewport_h=1200
          terminal_x=0
          terminal_y=900
          terminal_w=180
          terminal_h=155
          ;;
      esac
      printf '{"token":"%s","itemCount":30,"lastId":%s,"glass":true,"safeBottom":%s,"scrollY":%s,"contentHeight":%s,"layoutHeight":%s,"viewport":{"x":0,"y":0,"width":%s,"height":%s},"terminal":{"x":%s,"y":%s,"width":%s,"height":%s}}' "$probe_nonce" "$last_id" "$safe_bottom" "$scroll_y" "$content_height" "$layout_height" "$viewport_w" "$viewport_h" "$terminal_x" "$terminal_y" "$terminal_w" "$terminal_h" >"$home_end_file"
    fi
    ;;
esac
`;

const ARTIFACTS = [
  'app.log',
  'app.png',
  'backup.png',
  'detail.png',
  'detail_end.png',
  'home.png',
  'home_end.json',
  'home_end.png',
  'images_viewer.png',
  'login.png',
  'my_page.png',
  'new_works.png',
  'novel_detail.png',
  'novel_reader.png',
  'ranking_dark.png',
  'ranking_end.png',
  'ranking_preview.png',
  'search.png',
  'search_settings.png',
  'settings.png',
  'settings_dark.png',
  'summary.txt',
  'trending.png',
];

const hasSh = spawnSync('sh', ['-c', ':']).status === 0;

const runCheck = async (
  t,
  env = {},
  {
    withBundle = true,
    oldFiles = [],
    withCmp = true,
    withStuckMarker = false,
  } = {},
) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pxview-ios-launch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (...names) => path.join(dir, ...names);
  [
    ['bin'],
    ['container', 'Library', 'Caches'],
    ['home', 'Library', 'Logs', 'DiagnosticReports'],
    ['out'],
    ['PxViewR.app', 'Frameworks', 'React.framework'],
  ].forEach((names) => fs.mkdirSync(at(...names), { recursive: true }));
  fs.writeFileSync(at('PxViewR.app', 'Info.plist'), '');
  if (withBundle) fs.writeFileSync(at('PxViewR.app', 'main.jsbundle'), 'js');
  fs.writeFileSync(at('crash.ips'), crashReport);
  fs.writeFileSync(
    at('simulators.json'),
    JSON.stringify({
      runtimes: [runtime('18.5', ['iPhone 16 Pro', 'iPad Pro 11-inch (M4)'])],
    }),
  );
  const fake = (name, script) =>
    fs.writeFileSync(at('bin', name), script, { mode: 0o755 });
  fake('xcrun', FAKE_XCRUN);
  fake('xcodebuild', '#!/bin/sh\necho Xcode 16.4\necho Build version 16F6\n');
  fake(
    'plutil',
    '#!/bin/sh\necho "plutil $*" >>"$FAKE_DIR/calls.txt"\nif [ "$1" = -extract ]; then\ncase "$2" in\nCFBundleIdentifier) echo com.utopia.pxviewr ;;\nDTSDKName) echo iphonesimulator18.5 ;;\nDTSDKBuild) echo 22F76 ;;\nesac\nfi\nexit 0\n',
  );
  fake('codesign', '#!/bin/sh\necho "codesign $*" >>"$FAKE_DIR/calls.txt"\n');
  fake('xattr', '#!/bin/sh\n');
  if (!withCmp) fake('cmp', '#!/bin/sh\nexit 2\n');
  // The marker of the failed launch cannot be removed before the next one.
  if (withStuckMarker) {
    fake(
      'rm',
      `#!/bin/sh
case "$2" in
  */exp-shown-screen.txt) [ -d "$FAKE_DIR/failed-launch" ] && exit 1 ;;
esac
command -p rm "$@"
`,
    );
  }
  oldFiles.forEach((name) => fs.writeFileSync(at('out', name), 'old'));

  const check = spawn(
    'sh',
    [path.join(__dirname, 'ios-launch-check.sh'), at('PxViewR.app'), at('out')],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PATH: `${at('bin')}${path.delimiter}${process.env.PATH}`,
        HOME: at('home'),
        GITHUB_OUTPUT: at('outputs.txt'),
        FAKE_DIR: dir,
        FAKE_BLANK: '',
        FAKE_CRASH: 'none',
        FAKE_HOME_END: '',
        FAKE_FAILED_LAUNCH: 'none',
        FAKE_SCREENSHOTS: '',
        FAKE_STUCK: 'none',
        PXVIEW_IOS_SCREEN_TIMEOUT: '2',
        PXVIEW_IOS_SETTLE_SECONDS: '0.2',
        PXVIEW_IOS_CRASH_REPORT_TIMEOUT: '1',
        ...env,
      },
    },
  );
  const [stdout, stderr, status] = await Promise.all([
    text(check.stdout),
    text(check.stderr),
    new Promise((resolve, reject) => {
      check.on('error', reject);
      check.on('exit', resolve);
    }),
  ]);
  const [, run] = fs
    .readFileSync(at('outputs.txt'), 'utf8')
    .match(/^evidence_dir=(run-\w+)\n$/);
  // files of an earlier run are neither changed nor mixed with the new ones
  assert.deepEqual(fs.readdirSync(at('out')).sort(), [...oldFiles, run].sort());
  oldFiles.forEach((name) =>
    assert.equal(fs.readFileSync(at('out', name), 'utf8'), 'old'),
  );
  return {
    status,
    output: stdout + stderr,
    artifacts: fs.readdirSync(at('out', run)).sort(),
    summary: fs.readFileSync(at('out', run, 'summary.txt'), 'utf8'),
    calls: fs.existsSync(at('calls.txt'))
      ? fs.readFileSync(at('calls.txt'), 'utf8')
      : '',
  };
};

// Each one has a folder of its own and mostly waits.
describe('ios-launch-check.sh', { skip: !hasSh, concurrency: 4 }, () => {
  test('passes when every screen shows up', async (t) => {
    const { status, output, artifacts, summary, calls } = await runCheck(t);

    assert.equal(status, 0, output);
    assert.deepEqual(artifacts, ARTIFACTS);
    // says what was checked, and no more
    assert.match(summary, /ok {4}app: the process stayed alive .*not checked/);
    assert.match(summary, /ok {4}login: opened Auth\n/);
    assert.match(summary, /ok {4}home: opened Main\/Recommended\n/);
    assert.match(summary, /Xcode: Xcode 16\.4/);
    assert.match(summary, /Selected simulator SDK: 18\.5/);
    assert.match(summary, /Built app SDK: iphonesimulator18\.5 \(build 22F76\)/);
    assert.match(summary, /Simulator runtime: com\.apple\.CoreSimulator\.SimRuntime\.iOS-18-5/);
    assert.match(
      summary,
      /home_end: last item 10030 visible; scrollY=1200, glass=true, safeBottom=84, cellBottom=705, safeLimit=716\n/,
    );
    assert.match(calls, /-test_screen home_end@[a-z0-9]+/);
    assert.match(summary, /Real app: the process stayed alive, .*not checked/);
    assert.match(
      calls,
      /-replace CFBundleIdentifier -string com\.utopia\.pxviewr\.exp/,
    );
    // the signature of the app covers those of its frameworks
    const signed = calls.split('\n').filter((line) => /^codesign/.test(line));
    assert.match(signed[0], /React\.framework$/);
    assert.match(signed[1], /PxViewR\.app$/);
    assert.match(calls, /simctl delete FAKE-UDID/);
    assert.doesNotMatch(calls, /UISupportedInterfaceOrientations/);
  });

  test('opens the test screens of an iPad in landscape', async (t) => {
    const { status, output, summary, calls } = await runCheck(t, {
      PXVIEW_IOS_SIMULATOR: 'iPad',
      PXVIEW_IOS_LANDSCAPE: '1',
    });

    assert.equal(status, 0, output);
    assert.match(summary, /Simulator: type\.iPad-Pro-11-inch-\(M4\) /);
    // before the test app is signed
    assert.match(
      calls,
      /-replace UISupportedInterfaceOrientations~ipad -json \["UIInterfaceOrientationLandscapeLeft","UIInterfaceOrientationLandscapeRight"\] .*\n(.*\n)*codesign/,
    );
  });

  test('fails when an iPad landscape check measures a portrait window', async (t) => {
    const { status, summary } = await runCheck(t, {
      PXVIEW_IOS_SIMULATOR: 'iPad',
      PXVIEW_IOS_LANDSCAPE: '1',
      FAKE_HOME_END: 'portrait',
    });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}home_end:.*not landscape/);
  });

  for (const [mode, reason] of [
    ['missing', /missing or unreadable/],
    ['malformed', /missing or unreadable/],
    ['stale', /stale/],
    ['wrong-item', /last mock artwork was not measured/],
    ['clipped', /not fully visible/],
    ['no-scroll', /did not prove a scrolled/],
  ]) {
    test(`home_end fails with a distinct screenshot and ${mode} evidence`, async (t) => {
      const { status, summary, artifacts } = await runCheck(t, { FAKE_HOME_END: mode });
      assert.equal(status, 1);
      assert.match(summary, /FAIL {2}home_end:/);
      assert.match(summary, reason);
      assert.ok(artifacts.includes('home_end.png'));
      assert.match(summary, /ok {4}backup/);
    });
  }

  test('fails with the reason when the app crashes', async (t) => {
    const { status, output, artifacts, summary, calls } = await runCheck(t, {
      FAKE_CRASH: 'detail',
    });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}detail: the app crashed/);
    assert.match(summary, /ok {4}backup/); // the other screens are still checked
    assert.match(output, /Unhandled JS Exception: boom/);
    assert.ok(artifacts.includes('PxViewR-1.ips'));
    assert.match(calls, /simctl delete FAKE-UDID/);
  });

  test('fails when the real app crashes at once', async (t) => {
    const { status, summary } = await runCheck(t, { FAKE_CRASH: 'app' });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}app: the app crashed/);
  });

  test('fails when the app dies before its screenshot', async (t) => {
    const { status, summary } = await runCheck(t, {
      FAKE_SCREENSHOTS: 'app:app-dies backup:app-dies',
    });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}app: the app crashed/);
    assert.match(summary, /FAIL {2}backup: the app crashed/);
  });

  test('fails when a screen never shows up', async (t) => {
    const { status, summary, artifacts } = await runCheck(t, {
      FAKE_STUCK: 'login',
    });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}login: expected the screen Auth.*stuck/);
    assert.ok(artifacts.includes('login.png'));
  });

  test('fails when the app leaves the screen again', async (t) => {
    const { status, summary } = await runCheck(t, {
      FAKE_SCREENSHOTS: 'detail:app-leaves',
    });

    assert.equal(status, 1);
    assert.match(
      summary,
      /FAIL {2}detail: .* Detail, but .* 'Main\/Recommended'/,
    );
  });

  test('rejects a different tab under the same Main route', async (t) => {
    const { status, summary } = await runCheck(t, {
      FAKE_SCREENSHOTS: 'trending:app-leaves my_page:app-leaves',
    });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}trending: .* Main\/Trending, but .* 'Main\/Recommended'/);
    assert.match(summary, /FAIL {2}my_page: .* Main\/MyPageTab, but .* 'Main\/Recommended'/);
  });

  test('ignores the screen of a failed launch', async (t) => {
    const { status, output, summary } = await runCheck(t, {
      FAKE_FAILED_LAUNCH: 'login',
      FAKE_STUCK: 'login',
    });

    assert.match(output, /simctl launch failed \(attempt 1\)/);
    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}login: expected the screen Auth.*stuck/);
  });

  test('fails when nothing is drawn', async (t) => {
    const { status, summary } = await runCheck(t, { FAKE_BLANK: 'yes' });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}home: looks exactly like .*login\.png/);
  });

  test('refuses an app without its JavaScript', async (t) => {
    const { status, summary } = await runCheck(t, {}, { withBundle: false });

    assert.equal(status, 1);
    assert.match(summary, /no main\.jsbundle/);
  });

  test('fails without a screenshot', async (t) => {
    const { status, output, summary, artifacts } = await runCheck(
      t,
      { FAKE_SCREENSHOTS: 'app:missing login:error home:empty' },
      { oldFiles: ARTIFACTS },
    );

    assert.equal(status, 1);
    ['app', 'login', 'home'].forEach((name) => {
      assert.match(summary, new RegExp(`FAIL {2}${name}: no screenshot`));
      assert.ok(!artifacts.includes(`${name}.png`));
    });
    assert.match(output, /no display/); // the reason that simctl gave
    assert.match(summary, /ok {4}search/);
  });

  test('takes a failed screenshot once more', async (t) => {
    const { status, output, summary, artifacts } = await runCheck(t, {
      FAKE_SCREENSHOTS: 'login:error-once',
    });

    assert.equal(status, 0, output);
    assert.match(summary, /ok {4}login/);
    assert.deepEqual(artifacts, ARTIFACTS);
  });

  test('fails when screenshots cannot be compared', async (t) => {
    const { status, summary } = await runCheck(t, {}, { withCmp: false });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}home: cannot compare/);
  });

  test('keeps the files of an earlier run apart', async (t) => {
    const { status, artifacts } = await runCheck(
      t,
      {},
      {
        withBundle: false, // stops before it writes any of them
        oldFiles: [
          ...ARTIFACTS,
          'CoreSimulator.log',
          'PxViewR-0.ips',
          'something-else.png',
        ],
      },
    );

    assert.equal(status, 1);
    assert.deepEqual(artifacts, ['summary.txt']);
  });

  test('stops when an old screen cannot be cleared', async (t) => {
    const { status, output, summary } = await runCheck(
      t,
      { FAKE_FAILED_LAUNCH: 'login', FAKE_STUCK: 'login' },
      { withStuckMarker: true },
    );

    assert.equal(status, 1);
    assert.match(output, /cannot clear the previous route marker/);
    assert.match(summary, /FAIL {2}login: simctl could not start the app/);
  });

  test('takes no folder for a screenshot', async (t) => {
    const { status, summary, artifacts } = await runCheck(t, {
      FAKE_SCREENSHOTS: 'app:directory',
    });

    assert.equal(status, 1);
    assert.match(summary, /FAIL {2}app: no screenshot/);
    assert.ok(!artifacts.includes('app.png'));
  });
});
