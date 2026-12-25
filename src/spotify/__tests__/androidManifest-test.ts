import appJson from '../../../app.json';
import { SPOTIFY_CLIENT_ID, SPOTIFY_REDIRECT_URI } from '../config';

const RECEIVER = 'com.spotify.sdk.android.auth.browser.RedirectUriReceiverActivity';

// Runs only the plugin's change of the manifest.
jest.mock('expo/config-plugins', () => ({
    withAndroidManifest: (config: { mod: unknown }, action: (mod: unknown) => unknown) => ({ ...config, mod: action(config.mod) }),
}));
const plugin = jest.requireActual('../../../plugins/withSpotifyAndroidManifest');

const main = { $: { 'android:name': '.MainActivity' } };
const other = { $: { 'android:name': 'other', 'android:value': 'kept' } };
const build = (plugins: unknown) => plugin({
    plugins,
    mod: { modResults: { manifest: { $: {}, application: [{ $: {}, activity: [main], 'meta-data': [other] }] } } },
});
const application = (config: any) => config.mod.modResults.manifest.application[0];

describe('the Android manifest', () => {
    // Built with the package's own test values, Spotify refuses every sign-in and all playback.
    it("tells Spotify that this is Tempofy, over the package's own values, also when run twice", () => {
        const config = plugin(build(appJson.expo.plugins));

        expect(application(config)['meta-data']).toEqual([
            other,
            { $: { 'android:name': 'spotifyClientId', 'android:value': SPOTIFY_CLIENT_ID, 'tools:replace': 'android:value' } },
            { $: { 'android:name': 'spotifyRedirectUri', 'android:value': SPOTIFY_REDIRECT_URI, 'tools:replace': 'android:value' } },
        ]);
        expect(config.mod.modResults.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    });

    it("takes out Spotify's receiver, so that only MainActivity answers the callback", () => {
        const config = plugin(build(appJson.expo.plugins));

        expect(application(config).activity).toEqual([main, { $: { 'android:name': RECEIVER, 'tools:node': 'remove' } }]);
    });

    it('stops the build when the Spotify settings are missing', () => {
        expect(() => build([])).toThrow('no settings for @wwdrew/expo-spotify-sdk');
    });

    it('is corrected in every build', () => {
        expect(appJson.expo.plugins).toContain('./plugins/withSpotifyAndroidManifest');
    });
});
