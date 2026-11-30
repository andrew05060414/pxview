"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const REPO_SCRIPTS_DIR = __dirname;
const SH_SCRIPT = path.join(REPO_SCRIPTS_DIR, "install-android-release.sh");
const PS1_SCRIPT = path.join(REPO_SCRIPTS_DIR, "install-android-release.ps1");

function findShBinary() {
  if (process.platform === "win32") {
    const gitSh = "C:\\Program Files\\Git\\bin\\sh.exe";
    if (fs.existsSync(gitSh)) return gitSh;
  }
  const probe = spawnSync("sh", ["--version"], { encoding: "utf8", windowsHide: true });
  return probe.status === 0 ? "sh" : null;
}

function findPwshBinary() {
  const probe = spawnSync("pwsh", ["-NoLogo", "-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"], {
    encoding: "utf8",
    windowsHide: true,
  });
  return probe.status === 0 ? "pwsh" : null;
}

function createSandbox(t, apkFiles) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pxview-install-apk-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const scriptsDir = path.join(tmp, "scripts");
  const releaseDir = path.join(tmp, "android", "app", "build", "outputs", "apk", "release");
  const binDir = path.join(tmp, "bin");
  fs.mkdirSync(scriptsDir, { recursive: true });
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.mkdirSync(binDir, { recursive: true });

  fs.copyFileSync(SH_SCRIPT, path.join(scriptsDir, "install-android-release.sh"));
  fs.copyFileSync(PS1_SCRIPT, path.join(scriptsDir, "install-android-release.ps1"));

  for (const name of apkFiles) {
    fs.writeFileSync(path.join(releaseDir, name), "");
  }

  const fakeAdbJs = path.join(binDir, "fake-adb.js");
  fs.writeFileSync(
    fakeAdbJs,
    [
      '"use strict";',
      'const fs = require("node:fs");',
      'const args = process.argv.slice(2);',
      'const logPath = process.env.FAKE_ADB_LOG;',
      'if (logPath) fs.appendFileSync(logPath, JSON.stringify(args) + "\\n");',
      'if (args[0] === "shell" && args[1] === "getprop" && args[2] === "ro.product.cpu.abi") {',
      '  const abiExit = Number(process.env.FAKE_ADB_ABI_EXIT ?? "0");',
      '  if (abiExit !== 0) {',
      '    process.stderr.write("adb: no devices/emulators found\\n");',
      '    process.exit(abiExit);',
      '  }',
      '  process.stdout.write(process.env.FAKE_ADB_ABI ?? "");',
      '  process.exit(0);',
      '}',
      'if (args[0] === "install") {',
      '  const installExit = Number(process.env.FAKE_ADB_INSTALL_EXIT ?? "0");',
      '  if (installExit !== 0) {',
      '    process.stderr.write("adb: no devices/emulators found\\n");',
      '    process.exit(installExit);',
      '  }',
      '  process.stdout.write("Success\\n");',
      '  process.exit(0);',
      '}',
      'process.stderr.write("unexpected adb args: " + args.join(" ") + "\\n");',
      'process.exit(2);',
      "",
    ].join("\n")
  );

  const nodePosix = process.execPath.replace(/\\/g, "/");
  const fakeAdbPosix = fakeAdbJs.replace(/\\/g, "/");
  const shShim = path.join(binDir, "adb");
  fs.writeFileSync(shShim, `#!/usr/bin/env sh\nexec "${nodePosix}" "${fakeAdbPosix}" "$@"\n`);
  if (process.platform !== "win32") {
    fs.chmodSync(shShim, 0o755);
  }

  if (process.platform === "win32") {
    fs.writeFileSync(
      path.join(binDir, "adb.cmd"),
      `@echo off\r\n"${process.execPath}" "${fakeAdbJs}" %*\r\n`
    );
  }

  return {
    scriptsDir,
    releaseDir,
    binDir,
    logPath: path.join(tmp, "adb-calls.jsonl"),
  };
}

function runInstaller(runner, sandbox, envOverrides) {
  fs.writeFileSync(sandbox.logPath, "");
  const env = {
    ...process.env,
    PATH: `${sandbox.binDir}${path.delimiter}${process.env.PATH || ""}`,
    FAKE_ADB_LOG: sandbox.logPath,
    ...envOverrides,
  };
  const result =
    runner.kind === "sh"
      ? spawnSync(runner.bin, [path.join(sandbox.scriptsDir, "install-android-release.sh")], {
          encoding: "utf8",
          env,
          windowsHide: true,
        })
      : spawnSync(
          runner.bin,
          ["-NoLogo", "-NoProfile", "-File", path.join(sandbox.scriptsDir, "install-android-release.ps1")],
          {
            encoding: "utf8",
            env,
            windowsHide: true,
          }
        );

  const calls = fs
    .readFileSync(sandbox.logPath, "utf8")
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  return { result, calls };
}

const runners = [];
const shBin = findShBinary();
if (shBin) runners.push({ kind: "sh", label: "install-android-release.sh", bin: shBin });
const pwshBin = findPwshBinary();
if (pwshBin) runners.push({ kind: "ps1", label: "install-android-release.ps1", bin: pwshBin });

assert.ok(runners.length > 0, "Expected at least one script runner (sh or pwsh)");

for (const runner of runners) {
  test(`${runner.label}: arm64 device with arm64 and universal APKs installs arm64`, (t) => {
    const sandbox = createSandbox(t, [
      "app-arm64-v8a-release.apk",
      "app-universal-release.apk",
    ]);
    const { result, calls } = runInstaller(runner, sandbox, {
      FAKE_ADB_ABI: "arm64-v8a\r\n",
      FAKE_ADB_ABI_EXIT: "0",
      FAKE_ADB_INSTALL_EXIT: "0",
    });
    assert.equal(result.status, 0, result.stderr);
    const installCall = calls.find((c) => c[0] === "install");
    assert.ok(installCall, "expected adb install call");
    assert.equal(installCall[1], "-r");
    assert.equal(path.basename(installCall[2]), "app-arm64-v8a-release.apk");
  });

  test(`${runner.label}: x86_64 device with arm64 and universal APKs falls back to universal`, (t) => {
    const sandbox = createSandbox(t, [
      "app-arm64-v8a-release.apk",
      "app-universal-release.apk",
    ]);
    const { result, calls } = runInstaller(runner, sandbox, {
      FAKE_ADB_ABI: "x86_64\r\n",
      FAKE_ADB_ABI_EXIT: "0",
      FAKE_ADB_INSTALL_EXIT: "0",
    });
    assert.equal(result.status, 0, result.stderr);
    const installCall = calls.find((c) => c[0] === "install");
    assert.ok(installCall, "expected adb install call");
    assert.equal(installCall[1], "-r");
    assert.equal(path.basename(installCall[2]), "app-universal-release.apk");
  });

  test(`${runner.label}: x86_64 device with matching x86_64 APK selects x86_64`, (t) => {
    const sandbox = createSandbox(t, [
      "app-arm64-v8a-release.apk",
      "app-x86_64-release.apk",
      "app-universal-release.apk",
    ]);
    const { result, calls } = runInstaller(runner, sandbox, {
      FAKE_ADB_ABI: "x86_64\n",
      FAKE_ADB_ABI_EXIT: "0",
      FAKE_ADB_INSTALL_EXIT: "0",
    });
    assert.equal(result.status, 0, result.stderr);
    const installCall = calls.find((c) => c[0] === "install");
    assert.ok(installCall, "expected adb install call");
    assert.equal(path.basename(installCall[2]), "app-x86_64-release.apk");
  });

  test(`${runner.label}: ABI probe failure falls back to universal instead of arm64`, (t) => {
    const sandbox = createSandbox(t, [
      "app-arm64-v8a-release.apk",
      "app-universal-release.apk",
    ]);
    const { result, calls } = runInstaller(runner, sandbox, {
      FAKE_ADB_ABI: "",
      FAKE_ADB_ABI_EXIT: "1",
      FAKE_ADB_INSTALL_EXIT: "0",
    });
    assert.equal(result.status, 0, result.stderr);
    const installCall = calls.find((c) => c[0] === "install");
    assert.ok(installCall, "expected adb install call");
    assert.equal(path.basename(installCall[2]), "app-universal-release.apk");
  });

  test(`${runner.label}: no connected device exits non-zero without selecting arm64`, (t) => {
    const sandbox = createSandbox(t, [
      "app-arm64-v8a-release.apk",
      "app-universal-release.apk",
    ]);
    const { result, calls } = runInstaller(runner, sandbox, {
      FAKE_ADB_ABI: "",
      FAKE_ADB_ABI_EXIT: "1",
      FAKE_ADB_INSTALL_EXIT: "1",
    });
    assert.notEqual(result.status, 0);
    const installCalls = calls.filter((c) => c[0] === "install");
    for (const c of installCalls) {
      assert.notEqual(path.basename(c[2]), "app-arm64-v8a-release.apk");
    }
  });

  test(`${runner.label}: x86 device with only arm64 APK fails instead of installing arm64`, (t) => {
    const sandbox = createSandbox(t, ["app-arm64-v8a-release.apk"]);
    const { result, calls } = runInstaller(runner, sandbox, {
      FAKE_ADB_ABI: "x86\n",
      FAKE_ADB_ABI_EXIT: "0",
      FAKE_ADB_INSTALL_EXIT: "0",
    });
    assert.notEqual(result.status, 0);
    assert.equal(calls.filter((c) => c[0] === "install").length, 0);
  });

  test(`${runner.label}: empty release directory exits non-zero with error`, (t) => {
    const sandbox = createSandbox(t, []);
    const { result, calls } = runInstaller(runner, sandbox, {
      FAKE_ADB_ABI: "arm64-v8a\n",
      FAKE_ADB_ABI_EXIT: "0",
      FAKE_ADB_INSTALL_EXIT: "0",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Release APK not found/);
    assert.equal(calls.filter((c) => c[0] === "install").length, 0);
  });
}
