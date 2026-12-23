/** The Tempofy app on Apple Watch. See README.md in this folder. */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = config => ({
    type: 'watch',
    name: 'TempofyWatch',
    displayName: config.name,
    // com.ekorn.Tempofy.watch: has to be registered with Apple before a build for a real watch.
    bundleIdentifier: '.watch',
    deploymentTarget: '10.0',
    icon: '../../assets/icon.png',
    frameworks: ['SwiftUI', 'WatchConnectivity', 'UserNotifications'],
});
