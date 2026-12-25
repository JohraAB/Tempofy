// Android: one way back from Spotify's web page.
//
// Two activities answer tempofy-login://callback: Tempofy's own MainActivity
// (from `scheme` in app.json) and RedirectUriReceiverActivity, which comes with
// Spotify's sign-in library. Android then asks "Open with: Tempofy or Tempofy",
// and the second one leads nowhere. Take it out: the browser sign-in
// (src/spotify/browserSignIn.ts) comes back through MainActivity. A sign-in
// through the Spotify app does not use this address.
const { withAndroidManifest } = require('expo/config-plugins');

const RECEIVER = 'com.spotify.sdk.android.auth.browser.RedirectUriReceiverActivity';

const removeReceiver = (manifest) => {
    manifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const application = manifest.manifest.application[0];
    application.activity = [
        ...(application.activity ?? []).filter(activity => activity.$['android:name'] !== RECEIVER),
        { $: { 'android:name': RECEIVER, 'tools:node': 'remove' } },
    ];
    return manifest;
};

module.exports = config => withAndroidManifest(config, (mod) => {
    mod.modResults = removeReceiver(mod.modResults);
    return mod;
});
