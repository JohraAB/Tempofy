import appJson from '../../../app.json';

const RECEIVER = 'com.spotify.sdk.android.auth.browser.RedirectUriReceiverActivity';

// Runs only the plugin's change of the manifest.
jest.mock('expo/config-plugins', () => ({ withAndroidManifest: (config: unknown, action: (mod: unknown) => unknown) => action(config) }));
const plugin = jest.requireActual('../../../plugins/withSingleSpotifyCallback');

const activities = (mod: any) => mod.modResults.manifest.application[0].activity;

describe("Android's way back from the browser", () => {
    it("takes out Spotify's receiver and leaves MainActivity, also when run twice", () => {
        const main = { $: { 'android:name': '.MainActivity' } };
        const mod = { modResults: { manifest: { $: {}, application: [{ $: {}, activity: [main] }] } } };

        const once = plugin(mod);
        const twice = plugin(once);

        expect(activities(twice)).toEqual([main, { $: { 'android:name': RECEIVER, 'tools:node': 'remove' } }]);
        expect(twice.modResults.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    });

    it('is part of the build', () => {
        expect(appJson.expo.plugins).toContain('./plugins/withSingleSpotifyCallback');
    });
});
