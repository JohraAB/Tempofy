// getSentryExpoConfig wraps Expo's default Metro config and adds the debug IDs
// that Sentry uses to match a crash to its source map.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
