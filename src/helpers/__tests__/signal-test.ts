import { playSound } from '../../../modules/expo-audio-activity';

const mockAsset = { localUri: null as string | null, downloadAsync: jest.fn(async () => { mockAsset.localUri = 'file:///signal.wav'; }) };
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => mockAsset } }));
jest.mock('../../../modules/expo-audio-activity', () => ({ isDuckingAvailable: true, playSound: jest.fn() }));

const mockVibrate = jest.fn();
const mockPlatform = { OS: 'ios', isPad: false };
jest.mock('react-native/Libraries/Utilities/Platform', () => ({ __esModule: true, default: mockPlatform }));
jest.mock('react-native/Libraries/Vibration/Vibration', () => ({ __esModule: true, default: { vibrate: mockVibrate } }));

const load = (isPad = false): typeof import('../signal') => {
    mockPlatform.isPad = isPad;
    let module: typeof import('../signal') | undefined;
    jest.isolateModules(() => { module = jest.requireActual('../signal'); });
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
    expect(mockVibrate).toHaveBeenCalledTimes(vibrations);
});

it('still vibrates when the tones cannot be loaded', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockAsset.downloadAsync.mockRejectedValueOnce(new Error('no space'));
    await load().giveSignal('both');
    expect(mockVibrate).toHaveBeenCalledTimes(1);
    expect(playSound).not.toHaveBeenCalled();
});

it('offers no vibration on an iPad', () => {
    expect(load().SIGNAL_MODES).toEqual(['off', 'sound', 'vibration', 'both']);
    const { SIGNAL_MODES, usableSignal } = load(true);
    expect(SIGNAL_MODES).toEqual(['off', 'sound']);
    expect(['off', 'sound', 'vibration', 'both'].map(mode => usableSignal(mode as never))).toEqual(['off', 'sound', 'off', 'sound']);
});
