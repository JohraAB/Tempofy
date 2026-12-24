// Starts Firebase when the iOS app starts.
//
// @react-native-firebase/app 24 puts FirebaseApp.configure() above
// factory.startReactNative() in AppDelegate.swift. From Expo SDK 58 that call is
// in the scene delegate, so its plugin finds no place for the line, leaves it out
// and only warns. Version 27 of the package knows the new AppDelegate: remove this
// plugin when the app moves there.
const { withAppDelegate } = require('expo/config-plugins');

const CONFIGURE = 'FirebaseApp.configure()';
const LAUNCHED = /^([ \t]*)return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/m;

const addConfigure = (contents) => {
    if (contents.includes(CONFIGURE)) return contents;
    if (!LAUNCHED.test(contents)) {
        // Without the line every Firebase call fails, so stop the build.
        throw new Error('withFirebaseConfigure: no place for FirebaseApp.configure() in AppDelegate.swift');
    }
    const configured = contents.replace(LAUNCHED, (line, indent) => `${indent}${CONFIGURE}\n${line}`);
    return configured.includes('import FirebaseCore')
        ? configured
        : configured.replace(/^(internal )?import Expo$/m, line => `${line}\nimport FirebaseCore`);
};

module.exports = config => withAppDelegate(config, (mod) => {
    mod.modResults.contents = addConfigure(mod.modResults.contents);
    return mod;
});
