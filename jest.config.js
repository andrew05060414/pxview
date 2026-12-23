module.exports = {
  preset: '@react-native/jest-preset',
  transformIgnorePatterns: [
    'node_modules[\\/](?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-redux|react-native-.*|redux-persist-filesystem-storage)[\\/])',
  ],
};

