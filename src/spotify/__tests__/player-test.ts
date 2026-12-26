import { createPlayerFacade } from '../player';

// Errors the way the SDK throws them.
const connectionFailed = () => Object.assign(new Error('Connection refused'), { code: 'CONNECTION_FAILED', namespace: 'AppRemote' });
const notConnected = () => Object.assign(new Error('Not connected to the Spotify app.'), { code: 'NOT_CONNECTED', namespace: 'Player' });
const premiumRequired = () => Object.assign(new Error('Premium required'), { code: 'PREMIUM_REQUIRED', namespace: 'Player' });

const sdkState = {
    isPaused: false,
    playbackPosition: 12000,
    playbackSpeed: 1,
    contextTitle: 'ignored',
    track: { uri: 'spotify:track:a', name: 'Track a', duration: 180000, artist: { name: 'Artist' }, album: { name: 'ignored' } },
};

const setup = ({ connected = true } = {}) => {
    const player = {
        play: jest.fn().mockResolvedValue(undefined),
        pause: jest.fn().mockResolvedValue(undefined),
        resume: jest.fn().mockResolvedValue(undefined),
        skipNext: jest.fn().mockResolvedValue(undefined),
        skipPrevious: jest.fn().mockResolvedValue(undefined),
        seekTo: jest.fn().mockResolvedValue(undefined),
        queue: jest.fn().mockResolvedValue(undefined),
        getPlayerState: jest.fn().mockResolvedValue(sdkState),
    };
    const remote = {
        isConnected: jest.fn().mockReturnValue(connected),
        connect: jest.fn().mockResolvedValue(undefined),
        authorizeAndPlay: jest.fn().mockResolvedValue(undefined),
    };
    const getAccessToken = jest.fn().mockResolvedValue('fresh-token');
    const toUri = jest.fn((uri: string) => `checked:${uri}`);
    const facade = createPlayerFacade({ player, remote, toUri, getAccessToken });
    return { player, remote, getAccessToken, toUri, facade };
};

describe('player facade', () => {
    describe('when Spotify is connected', () => {
        it('plays a track without connecting again', async () => {
            const { facade, player, remote } = setup();

            await facade.playUri('spotify:track:a');

            expect(player.play).toHaveBeenCalledWith('checked:spotify:track:a');
            expect(remote.connect).not.toHaveBeenCalled();
            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        });

        it('peekPlayerState tells what Spotify is doing, or null when that fails', async () => {
            const { facade, player } = setup();

            await expect(facade.peekPlayerState?.()).resolves.toEqual(await facade.getPlayerState());
            player.getPlayerState.mockRejectedValueOnce(new Error('Timeout'));
            await expect(facade.peekPlayerState?.()).resolves.toBeNull();
        });

        it('passes every command to the player', async () => {
            const { facade, player } = setup();

            await facade.pause();
            await facade.resume();
            await facade.skipToNext();
            await facade.skipToPrevious();
            await facade.seek(15000);
            await facade.queue('spotify:track:b');

            expect(player.pause).toHaveBeenCalledTimes(1);
            expect(player.resume).toHaveBeenCalledTimes(1);
            expect(player.skipNext).toHaveBeenCalledTimes(1);
            expect(player.skipPrevious).toHaveBeenCalledTimes(1);
            expect(player.seekTo).toHaveBeenCalledWith(15000);
            expect(player.queue).toHaveBeenCalledWith('checked:spotify:track:b');
        });

        it('gives the player state in the shape the app uses', async () => {
            const { facade } = setup();

            await expect(facade.getPlayerState()).resolves.toEqual({
                isPaused: false,
                playbackPosition: 12000,
                track: { uri: 'spotify:track:a', name: 'Track a', duration: 180000, artist: { name: 'Artist' } },
            });
        });
    });

    describe('when Spotify is not connected', () => {
        it('connects with a current token before the command', async () => {
            const { facade, player, remote, getAccessToken } = setup({ connected: false });

            await facade.playUri('spotify:track:a');

            expect(getAccessToken).toHaveBeenCalledTimes(1);
            expect(remote.connect).toHaveBeenCalledWith('fresh-token');
            expect(remote.connect.mock.invocationCallOrder[0]).toBeLessThan(player.play.mock.invocationCallOrder[0]);
        });
    });

    describe('when a command is not wanted any more', () => {
        /** A command that Spotify only answers when `fail` is called, with a lost connection. */
        const unanswered = (name: 'play' | 'resume' | 'seekTo' | 'skipNext') => {
            const context = setup();
            let fail = () => {};
            context.player[name].mockReturnValue(new Promise<void>((_, reject) => {
                fail = () => reject(Object.assign(new Error('terminated'), { code: 'CONNECTION_LOST' }));
            }));
            return { ...context, fail: () => fail() };
        };
        const COMMANDS = [
            ['play', (facade: ReturnType<typeof setup>['facade'], isWanted?: () => boolean) => facade.playUri('spotify:track:a', isWanted)],
            ['resume', (facade: ReturnType<typeof setup>['facade'], isWanted?: () => boolean) => facade.resume(isWanted)],
            ['seekTo', (facade: ReturnType<typeof setup>['facade'], isWanted?: () => boolean) => facade.seek(1000, isWanted)],
            ['skipNext', (facade: ReturnType<typeof setup>['facade'], isWanted?: () => boolean) => facade.skipToNext(isWanted)],
        ] as const;

        it.each(COMMANDS)('%s: a lost connection that is told late does not wake Spotify, which would start the music', async (name, give) => {
            for (const isWanted of [true, false]) {
                const { facade, player, remote, fail } = unanswered(name);
                let wanted = true;
                const answer = give(facade, () => wanted).then(() => 'done', () => 'failed');
                await Promise.resolve();
                await Promise.resolve();
                expect(player[name]).toHaveBeenCalledTimes(1);
                player[name].mockResolvedValue(undefined);

                wanted = isWanted;
                fail();

                expect(await answer).toBe(isWanted ? 'done' : 'failed');
                expect(remote.authorizeAndPlay).toHaveBeenCalledTimes(isWanted ? 1 : 0);
            }
        });

        it.each(COMMANDS)('%s: is not sent when that happened while it was connecting', async (name, give) => {
            const { facade, player, remote } = setup({ connected: false });
            let wanted = true;
            remote.connect.mockImplementation(async () => { wanted = false; });

            await expect(give(facade, () => wanted)).rejects.toThrow('Not wanted any more');

            expect(player[name]).not.toHaveBeenCalled();
            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        });

        it('does not wake Spotify when that happened while it got a token', async () => {
            const { facade, player, remote, getAccessToken } = setup();
            player.play.mockRejectedValue(notConnected());
            let wanted = true;
            getAccessToken.mockImplementation(async () => {
                wanted = false;
                return 'token';
            });

            await expect(facade.playUri('spotify:track:a', () => wanted)).rejects.toThrow();

            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        });
    });

    describe('when Spotify is suspended', () => {
        // Plain connect() cannot revive a suspended Spotify.
        const suspended = () => {
            const context = setup({ connected: false });
            context.remote.connect.mockRejectedValue(connectionFailed());
            // Waking brings the connection back.
            context.remote.authorizeAndPlay.mockImplementation(async () => {
                context.remote.isConnected.mockReturnValue(true);
            });
            return context;
        };

        it('playUri wakes Spotify with the track, in one step', async () => {
            const { facade, player, remote } = suspended();

            await facade.playUri('spotify:track:a');

            expect(remote.authorizeAndPlay).toHaveBeenCalledTimes(1);
            expect(remote.authorizeAndPlay).toHaveBeenCalledWith('fresh-token', 'spotify:track:a', expect.any(Function));
            expect(player.play).not.toHaveBeenCalled();
        });

        it('resume wakes Spotify with no track, which resumes the current one', async () => {
            const { facade, player, remote } = suspended();

            await facade.resume();

            expect(remote.authorizeAndPlay).toHaveBeenCalledWith('fresh-token', undefined, expect.any(Function));
            expect(player.resume).not.toHaveBeenCalled();
        });

        it('skipToNext wakes Spotify, then skips', async () => {
            const { facade, player, remote } = suspended();

            await facade.skipToNext();

            expect(remote.authorizeAndPlay).toHaveBeenCalledWith('fresh-token', undefined, expect.any(Function));
            expect(player.skipNext).toHaveBeenCalledTimes(1);
            expect(remote.authorizeAndPlay.mock.invocationCallOrder[0]).toBeLessThan(player.skipNext.mock.invocationCallOrder[0]);
        });

        it('skipToPrevious wakes Spotify, then skips back', async () => {
            const { facade, player, remote } = suspended();

            await facade.skipToPrevious();

            expect(remote.authorizeAndPlay).toHaveBeenCalledTimes(1);
            expect(player.skipPrevious).toHaveBeenCalledTimes(1);
        });

        it('seek wakes Spotify, then seeks', async () => {
            const { facade, player, remote } = suspended();

            await facade.seek(15000);

            expect(remote.authorizeAndPlay).toHaveBeenCalledTimes(1);
            expect(player.seekTo).toHaveBeenCalledTimes(1);
            expect(player.seekTo).toHaveBeenCalledWith(15000);
        });

        it('queue does not wake Spotify: there is no music to go on after', async () => {
            const { facade, player, remote } = suspended();

            await expect(facade.queue('spotify:track:b')).rejects.toBeTruthy();

            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
            expect(player.queue).not.toHaveBeenCalled();
        });

        it('recovers when the connection drops between the check and the command', async () => {
            const { facade, player, remote } = setup();
            player.seekTo.mockRejectedValueOnce(notConnected());

            await facade.seek(15000);

            expect(remote.authorizeAndPlay).toHaveBeenCalledTimes(1);
            expect(player.seekTo).toHaveBeenCalledTimes(2);
        });

        it('tries the command again only once', async () => {
            const { facade, player, remote } = suspended();
            player.skipNext.mockRejectedValue(notConnected());

            await expect(facade.skipToNext()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });

            expect(remote.authorizeAndPlay).toHaveBeenCalledTimes(1);
            expect(player.skipNext).toHaveBeenCalledTimes(1);
        });

        it('fails with the wake error when Spotify cannot be woken', async () => {
            const { facade, remote } = suspended();
            remote.authorizeAndPlay.mockRejectedValue(connectionFailed());

            await expect(facade.playUri('spotify:track:a')).rejects.toMatchObject({ code: 'CONNECTION_FAILED' });
        });

        it('pause does not wake Spotify: a Spotify that cannot be reached is not playing', async () => {
            const { facade, player, remote } = suspended();

            await expect(facade.pause()).resolves.toBeUndefined();

            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
            expect(player.pause).not.toHaveBeenCalled();
        });

        it('peekPlayerState gives null, and neither connects nor wakes Spotify', async () => {
            const { facade, player, remote } = suspended();

            await expect(facade.peekPlayerState?.()).resolves.toBeNull();
            expect(remote.connect).not.toHaveBeenCalled();
            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
            expect(player.getPlayerState).not.toHaveBeenCalled();
        });

        it('getPlayerState gives undefined and does not wake Spotify', async () => {
            const { facade, remote } = suspended();

            await expect(facade.getPlayerState()).resolves.toBeUndefined();
            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        });

        it('still recovers when the code was lost and only the message says so', async () => {
            const { facade, remote } = setup({ connected: false });
            remote.connect.mockRejectedValue(Object.assign(new Error('Connection refused'), { code: 'UNKNOWN' }));

            await facade.playUri('spotify:track:a');

            expect(remote.authorizeAndPlay).toHaveBeenCalledWith('fresh-token', 'spotify:track:a', expect.any(Function));
        });
    });

    describe('other failures', () => {
        it('are passed on without waking Spotify', async () => {
            const { facade, player, remote } = setup();
            player.play.mockRejectedValue(premiumRequired());
            player.seekTo.mockRejectedValue(premiumRequired());

            await expect(facade.playUri('spotify:track:a')).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });
            await expect(facade.seek(1000)).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });

            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        });

        it('include not being signed in', async () => {
            const { facade, remote, getAccessToken } = setup({ connected: false });
            getAccessToken.mockRejectedValue(new Error('Not authenticated with Spotify.'));

            await expect(facade.playUri('spotify:track:a')).rejects.toThrow('Not authenticated with Spotify.');
            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        });

        it('pause treats "nothing to pause" as done', async () => {
            const { facade, player } = setup();
            player.pause.mockRejectedValue(Object.assign(new Error('The request failed.'), { code: 'UNKNOWN', namespace: 'Player' }));

            await expect(facade.pause()).resolves.toBeUndefined();
        });

        it('pause passes on a failure it does not recognise', async () => {
            const { facade, player } = setup();
            player.pause.mockRejectedValue(premiumRequired());

            await expect(facade.pause()).rejects.toMatchObject({ code: 'PREMIUM_REQUIRED' });
        });

        it('a bad URI fails before anything is sent', async () => {
            const { facade, player, toUri, remote } = setup();
            toUri.mockImplementation(() => {
                throw new Error('Invalid Spotify URI');
            });

            await expect(facade.playUri('nonsense')).rejects.toThrow('Invalid Spotify URI');
            expect(player.play).not.toHaveBeenCalled();
            expect(remote.authorizeAndPlay).not.toHaveBeenCalled();
        });
    });
});
