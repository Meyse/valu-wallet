module.exports = {
  root: true,
  extends: '@react-native',
  // shim.js sets global.Buffer before the app loads.
  globals: {Buffer: 'readonly'},
};
