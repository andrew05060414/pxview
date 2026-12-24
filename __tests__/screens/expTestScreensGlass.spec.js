/** The test screens as iOS 26 and later draw them. */
jest.mock('../../src/common/helpers/liquidGlass', () => ({
  __esModule: true,
  default: true,
}));
jest.mock('@callstack/liquid-glass', () => ({
  LiquidGlassView: 'LiquidGlassView',
}));

require('./expTestScreens.spec');
