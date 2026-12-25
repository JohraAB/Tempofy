// Android: two corrections to what the Spotify packages put in the manifest.
//
// 1. Who Tempofy is. @wwdrew/expo-spotify-sdk 2.3.2 is built with the
//    client ID and callback address of its own unit tests, and those win over
//    the ones its plugin sets for the app. Spotify then turns Tempofy away, for
//    signing in and for playing (AUTHENTICATION_SERVICE_UNKNOWN_ERROR). Set both
//    in the app's own manifest, which wins over a package's.
// 2. One way back from Spotify's web page. Two activities answer
//    tempofy-login://callback: Tempofy's own MainActivity (from `scheme` in
//    app.json) and RedirectUriReceiverActivity, from Spotify's sign-in library.
//    Android then asks "Open with: Tempofy or Tempofy", and the second one leads
//    nowhere. Take it out: the browser sign-in (src/spotify/browserSignIn.ts)
//    comes back through MainActivity. A sign-in through the Spotify app does not
//    use this address.
const { withAndroidManifest } = require('expo/config-plugins');

const SDK = '@wwdrew/expo-spotify-sdk';
const RECEIVER = 'com.spotify.sdk.android.auth.browser.RedirectUriReceiverActivity';

// The list without `name`, and then `entry` for it, so running twice changes nothing.
const put = (list = [], name, entry) => [
    ...list.filter(item => item.$['android:name'] !== name),
    { $: { 'android:name': name, ...entry } },
];

module.exports = (config) => {
    const settings = config.plugins?.find(plugin => Array.isArray(plugin) && plugin[0] === SDK)?.[1];
    if (!settings?.clientID || !settings.scheme || !settings.host) {
        // Without them the app would be built with the package's test values.
        throw new Error(`withSpotifyAndroidManifest: no settings for ${SDK} in app.json`);
    }
    return withAndroidManifest(config, (mod) => {
        const { manifest } = mod.modResults;
        manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
        const application = manifest.application[0];
        const setValue = (name, value) => {
            application['meta-data'] = put(application['meta-data'], name, {
                'android:value': value,
                'tools:replace': 'android:value',
            });
        };
        setValue('spotifyClientId', settings.clientID);
        setValue('spotifyRedirectUri', `${settings.scheme}://${settings.host}`);
        application.activity = put(application.activity, RECEIVER, { 'tools:node': 'remove' });
        return mod;
    });
};
