/** The Tempofy app on Apple Watch. See src/watch/README.md, and keep notes out of this folder: they end up in the app. */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = config => ({
    type: 'watch',
    name: 'TempofyWatch',
    displayName: config.name,
    // com.ekorn.Tempofy.watchkitapp, and no other: an old Tempofy had a watch app
    // with this identifier, and Apple refuses an update that changes it (ITMS-90477).
    bundleIdentifier: '.watchkitapp',
    deploymentTarget: '10.0',
    icon: '../../assets/icon.png',
    frameworks: ['SwiftUI', 'WatchConnectivity', 'UserNotifications'],
});
