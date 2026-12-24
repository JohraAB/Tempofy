import { playSound } from '../../../modules/expo-audio-activity';

const mockAsset = { localUri: null as string | null, downloadAsync: jest.fn(async () => { mockAsset.localUri = 'file:///signal.wav'; }) };
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => mockAsset } }));
jest.mock('../../../modules/expo-audio-activity', () => ({ isDuckingAvailable: true, playSound: jest.fn() }));

const vibrate = jest.fn();

const load = (isPad = false): typeof import('../signal') => {
    let module: typeof import('../signal') | undefined;
    jest.isolateModules(() => {
        const native = jest.requireActual<typeof import('react-native')>('react-native');
        jest.spyOn(native.Platform as { isPad: boolean }, 'isPad', 'get').mockReturnValue(isPad);
        jest.spyOn(native.Vibration, 'vibrate').mockImplementation(vibrate);
        module = jest.requireActual('../signal');
    });
    return module!;
};

beforeEach(() => {
    jest.clearAllMocks();
    mockAsset.localUri = null;
});

it.each([['off', 0, 0], ['sound', 1, 0], ['vibration', 0, 1], ['both', 1, 1]] as const)('%s', async (mode, sounds, vibrations) => {
    const { giveSignal } = load();
    await giveSignal(mode);
    expect(playSound).toHaveBeenCalledTimes(sounds);
    if (sounds) expect(playSound).toHaveBeenCalledWith('file:///signal.wav');
    expect(vibrate).toHaveBeenCalledTimes(vibrations);
});

it('still vibrates when the tones cannot be loaded', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockAsset.downloadAsync.mockRejectedValueOnce(new Error('no space'));
    await load().giveSignal('both');
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(playSound).not.toHaveBeenCalled();
});

it('offers no vibration on an iPad', () => {
    expect(load().SIGNAL_MODES).toEqual(['off', 'sound', 'vibration', 'both']);
    expect(load(true).SIGNAL_MODES).toEqual(['off', 'sound']);
});
