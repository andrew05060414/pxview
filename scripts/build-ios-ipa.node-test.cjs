'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const unix = { skip: process.platform === 'win32' };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pxview ipa test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (...args) => path.join(dir, ...args);
  for (const name of ['ios', 'bin', 'scripts', 'artifacts', 'temp']) fs.mkdirSync(at(name));
  fs.copyFileSync(path.join(__dirname, 'build-ios-ipa.sh'), at('scripts', 'build-ios-ipa.sh'));
  const tool = (name, body) => fs.writeFileSync(at('bin', name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o755 });
  tool('build', `while [ "$1" != -archivePath ]; do shift; done
 echo "$2" > "$BUILD_LOG"
 [ "$SCENARIO" != build-failure ] || exit 1
 app="$2/Products/Applications/PxViewR.app"
 mkdir -p "$app"
 for file in PxViewR Info.plist main.jsbundle; do echo bytes > "$app/$file"; done
 if [ "$SCENARIO" = missing-bundle ]; then : > "$app/main.jsbundle"; fi
 `);
  const oldArchive = at('ios', 'build-device', 'PxViewR.xcarchive');
  fs.mkdirSync(oldArchive, { recursive: true });
  fs.writeFileSync(path.join(oldArchive, 'keep'), 'old archive');
  const output = at('artifacts', 'release file.ipa');
  const run = (args, scenario = 'ok') => spawnSync('sh', [at('scripts', 'build-ios-ipa.sh'), ...args], {
    cwd: dir, encoding: 'utf8',
    env: { ...process.env, XCODEBUILD: at('bin', 'build'), PATH: at('bin') + path.delimiter + process.env.PATH,
      TMPDIR: at('temp'), BUILD_LOG: at('build.log'), SCENARIO: scenario },
  });
  return { at, output, run, tool, oldArchive };
}

test('invalid outputs are rejected before building; unrelated files are untouched', unix, (t) => {
  const { at, run } = fixture(t);
  const target = at('artifacts', 'original');
  fs.writeFileSync(target, 'keep');
  fs.mkdirSync(at('directory.ipa'));
  fs.writeFileSync(at('directory.ipa', 'keep'), 'keep');
  fs.symlinkSync(target, at('linked.ipa'));
  fs.symlinkSync(at('absent'), at('dangling.ipa'));
  for (const args of [['directory.ipa'], ['linked.ipa'], ['dangling.ipa'], ['artifacts/original'], [''], ['.ipa'], ['a.ipa', 'b.ipa']]) {
    assert.notEqual(run(args).status, 0, String(args));
  }
  assert.ok(fs.lstatSync(at('linked.ipa')).isSymbolicLink());
  assert.ok(fs.lstatSync(at('dangling.ipa')).isSymbolicLink());
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
  assert.equal(fs.readFileSync(at('directory.ipa', 'keep'), 'utf8'), 'keep');
  assert.ok(!fs.existsSync(at('build.log')));
});

for (const scenario of ['build-failure', 'missing-bundle', 'zip-failure', 'corrupt-zip']) {
  test(scenario + ' preserves the previous IPA and archive', unix, (t) => {
    const { at, run, tool, output, oldArchive } = fixture(t);
    fs.writeFileSync(output, 'known good');
    if (scenario === 'zip-failure' || scenario === 'corrupt-zip') {
      tool('zip', 'echo partial > "$2"\nexit ' + (scenario === 'zip-failure' ? '1' : '0') + '\n');
    }
    assert.notEqual(run([output], scenario).status, 0);
    assert.equal(fs.readFileSync(output, 'utf8'), 'known good');
    assert.equal(fs.readFileSync(path.join(oldArchive, 'keep'), 'utf8'), 'old archive');
    assert.deepEqual(fs.readdirSync(at('artifacts')), [path.basename(output)]);
    assert.deepEqual(fs.readdirSync(at('temp')), []);
  });
}

test('success publishes a complete ZIP under the requested name', unix, (t) => {
  const { at, run, output, oldArchive } = fixture(t);
  fs.writeFileSync(output, 'old');
  const r = run([output]);
  assert.equal(r.status, 0, r.stderr);
  const unzip = spawnSync('unzip', ['-p', output, 'Payload/PxViewR.app/main.jsbundle'], { encoding: 'utf8' });
  assert.equal(unzip.status, 0, unzip.stderr);
  assert.equal(unzip.stdout, 'bytes\n');
  assert.equal(fs.readFileSync(path.join(oldArchive, 'keep'), 'utf8'), 'old archive');
  assert.deepEqual(fs.readdirSync(at('artifacts')), [path.basename(output)]);
  assert.deepEqual(fs.readdirSync(at('temp')), []);
});
