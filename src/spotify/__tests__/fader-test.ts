const load = (isDuckingAvailable: boolean) => {
    jest.resetModules();
    const native = { isDuckingAvailable, duckOthers: jest.fn(), restoreOthers: jest.fn() };
    jest.doMock('../../../modules/expo-audio-activity', () => native);
    const { spotifyFader } = jest.requireActual<typeof import('../fader')>('../fader');
    return { native, spotifyFader };
};

it('turns Spotify down for as long as the native side allows, and up', () => {
    const { native, spotifyFader } = load(true);

    spotifyFader?.lower();
    expect(native.duckOthers).toHaveBeenCalledWith();
    spotifyFader?.raise();
    expect(native.restoreOthers).toHaveBeenCalledTimes(1);
    expect(spotifyFader?.leadMs).toBe(1200);
});

it('is not there when the phone or the build cannot do it', () => {
    expect(load(false).spotifyFader).toBeUndefined();
});
