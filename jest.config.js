module.exports = {
  preset: '@react-native/jest-preset',
  // Modules are loaded on first use, so the first test of a file also pays for
  // compiling the screens it opens. Without a cache, as on CI, that alone can
  // take longer than the default five seconds.
  testTimeout: 30000,
  transformIgnorePatterns: [
    'node_modules[\\/](?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-redux|react-native-.*|redux-persist-filesystem-storage)[\\/])',
  ],
};

