#!/usr/bin/env node
// The JSON parts of ios-launch-check.sh.
const fs = require('fs');

const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
};

const isSameVersion = (a, b, parts) =>
  a.split('.').slice(0, parts).join('.') ===
  b.split('.').slice(0, parts).join('.');

const byScore = (score) => (a, b) => {
  const [x, y] = [score(a), score(b)];
  const i = x.findIndex((value, index) => value !== y[index]);
  return i < 0 ? 0 : y[i] - x[i];
};

// CI images change their simulators without notice, so nothing is fixed here:
// - the runtime of the SDK that built the app, else the newest one
// - the newest iPhone it supports, first those with a Dynamic Island, where a
//   wrong layout below the status bar shows
// - an iPhone without a number only when no runtime has another one: simctl
//   takes no screenshot of the two displays of an iPhone Duo
const pickSimulator = ({ runtimes = [] }, sdkVersion, wantedDevice) => {
  const candidates = runtimes
    .filter(
      ({ identifier, isAvailable }) =>
        isAvailable && /SimRuntime\.iOS-/.test(identifier),
    )
    .sort((a, b) => compareVersions(b.version, a.version))
    .sort(
      byScore(({ version }) => [
        Number(isSameVersion(version, sdkVersion, 2)),
        Number(isSameVersion(version, sdkVersion, 1)),
      ]),
    );

  const deviceScore = ({ name }) => {
    const [, number = 0, model] = /^iPhone (\d+)( Pro)?$/.exec(name) || [];
    const hasDynamicIsland = number >= 15 || (number === '14' && model);
    return [hasDynamicIsland ? 1 : 0, Number(number), model ? 1 : 0];
  };
  // "iPad" is any iPad: the newest Pro with 11 inches, if there is one.
  const isAnyIPad = wantedDevice === 'iPad';
  const iPadScore = ({ name }) => [
    Number(/^iPad Pro.*11-inch/.test(name)),
    Number((/\(M(\d+)\)/.exec(name) || [])[1] || 0),
  ];
  const wanted = isAnyIPad
    ? [(name) => name.startsWith('iPad')]
    : [(name) => name === wantedDevice];
  const choices = wantedDevice
    ? wanted
    : [(name) => /^iPhone \d/.test(name), (name) => name.startsWith('iPhone')];
  for (const isWanted of choices) {
    for (const runtime of candidates) {
      const [device] = (runtime.supportedDeviceTypes || [])
        .filter(({ name }) => isWanted(name))
        .sort(byScore(isAnyIPad ? iPadScore : deviceScore));
      if (device) return `${device.identifier} ${runtime.identifier}`;
    }
  }
  return null;
};

// An .ips file is one line of JSON about the report, then the report as JSON.
const summarizeCrash = (ips) => {
  const report = JSON.parse(ips.slice(ips.indexOf('\n') + 1));
  const { exception = {}, termination = {}, usedImages = [] } = report;
  const frames = (list = []) =>
    list.slice(0, 15).map(({ symbol, imageIndex, imageOffset }) => {
      const image = usedImages[imageIndex] || {};
      return `    ${image.name || '?'}  ${symbol || `+${imageOffset}`}`;
    });
  const thread = (report.threads || [])[report.faultingThread] || {};
  return [
    `Crash: ${exception.type || '?'} ${exception.signal || ''}`,
    termination.indicator && `  ${termination.indicator}`,
    // the message of a JavaScript error is in one of these two
    report.exceptionReason && `  ${JSON.stringify(report.exceptionReason)}`,
    ...Object.values(report.asi || {}).map((lines) => `  ${lines.join(' ')}`),
    ...(report.lastExceptionBacktrace
      ? ['  Exception thrown at:', ...frames(report.lastExceptionBacktrace)]
      : []),
    `  Crashed thread ${thread.queue || thread.name || ''}:`,
    ...frames(thread.frames),
  ]
    .filter(Boolean)
    .join('\n');
};

// The marker is written by the EXP app after measuring native views in window
// coordinates, not by the launcher. A strict fresh nonce and exact fixture
// last item prevent the previous route or a shorter list from passing.
const checkHomeEnd = (report, nonce, { requireLandscape = false } = {}) => {
  if (!report || typeof report !== 'object' || !nonce ||
      report.token !== nonce) {
    return 'missing or stale home_end marker';
  }
  if (report.itemCount !== 30 || report.lastId !== 10030) {
    return 'last mock artwork was not measured';
  }
  const { viewport, terminal, glass, safeBottom, scrollY,
    contentHeight, layoutHeight } = report;
  const rect = (box) =>
    box && [box.x, box.y, box.width, box.height].every(Number.isFinite) &&
    box.width > 0 && box.height > 0;
  if (!rect(viewport) || !rect(terminal) ||
      ![safeBottom, scrollY, contentHeight, layoutHeight].every(Number.isFinite) ||
      typeof glass !== 'boolean' || safeBottom < 0 ||
      (glass && safeBottom <= 0) || safeBottom >= viewport.height) {
    return 'missing or invalid native geometry / safe area';
  }
  if (requireLandscape && viewport.width <= viewport.height) {
    return 'home_end viewport is not landscape';
  }
  const tolerance = 1;
  if (scrollY <= tolerance || contentHeight <= layoutHeight + tolerance ||
      Math.abs(layoutHeight - viewport.height) > tolerance) {
    return 'home_end did not prove a scrolled, measured viewport';
  }
  if (terminal.x < viewport.x - tolerance ||
      terminal.x + terminal.width > viewport.x + viewport.width + tolerance ||
      terminal.y < viewport.y - tolerance ||
      terminal.y + terminal.height >
        viewport.y + viewport.height - safeBottom + tolerance) {
    return 'last mock artwork is not fully visible above the bottom safe area';
  }
  return null;
};

if (require.main === module) {
  const [command, file, sdkVersion = '', orientation = ''] = process.argv.slice(2);
  if (command === 'check-home-end') {
    if (orientation && orientation !== '--landscape') {
      console.error(`unknown check-home-end flag: ${orientation}`);
      process.exit(1);
    }
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > 4096) throw new Error();
      const report = JSON.parse(fs.readFileSync(file, 'utf8'));
      const error = checkHomeEnd(report, sdkVersion, {
        requireLandscape: orientation === '--landscape',
      });
      if (error) {
        console.error(error);
        process.exit(1);
      }
      console.log(
        `last item ${report.lastId} visible; scrollY=${report.scrollY}, glass=${report.glass}, safeBottom=${report.safeBottom}, cellBottom=${report.terminal.y + report.terminal.height}, safeLimit=${report.viewport.y + report.viewport.height - report.safeBottom}`,
      );
    } catch {
      console.error('missing or unreadable home_end marker');
      process.exit(1);
    }
  } else if (command === 'pick-simulator') {
    const content = fs.readFileSync(file, 'utf8');
    const simulators = JSON.parse(content);
    const simulator = pickSimulator(
      simulators,
      sdkVersion,
      process.env.PXVIEW_IOS_SIMULATOR,
    );
    if (!simulator) {
      console.error(
        'Installed runtimes:',
        (simulators.runtimes || []).map(({ name }) => name).join(', '),
      );
      process.exit(1);
    }
    console.log(simulator);
  } else {
    console.log(summarizeCrash(fs.readFileSync(file, 'utf8')));
  }
}

module.exports = { pickSimulator, summarizeCrash, checkHomeEnd };
