import { Platform, Vibration } from 'react-native';
import { playSound } from '../../../modules/expo-audio-activity';

const mockAsset = { localUri: null as string | null, downloadAsync: jest.fn(async () => { mockAsset.localUri = 'file:///signal.wav'; }) };
jest.mock('expo-asset', () => ({ Asset: { fromModule: () => mockAsset } }));
jest.mock('../../../modules/expo-audio-activity', () => ({ isDuckingAvailable: true, playSound: jest.fn() }));

const load = (): typeof import('../signal') => {
    let module: typeof import('../signal') | undefined;
    jest.isolateModules(() => { module = jest.requireActual('../signal'); });
    return module!;
};

beforeEach(() => {
    jest.clearAllMocks();
    mockAsset.localUri = null;
    jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
});

it.each([['off', 0, 0], ['sound', 1, 0], ['vibration', 0, 1], ['both', 1, 1]] as const)('%s', async (mode, sounds, vibrations) => {
    const { giveSignal } = load();
    await giveSignal(mode);
    expect(playSound).toHaveBeenCalledTimes(sounds);
    if (sounds) expect(playSound).toHaveBeenCalledWith('file:///signal.wav');
    expect(Vibration.vibrate).toHaveBeenCalledTimes(vibrations);
});

it('still vibrates when the tones cannot be loaded', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    mockAsset.downloadAsync.mockRejectedValueOnce(new Error('no space'));
    await load().giveSignal('both');
    expect(Vibration.vibrate).toHaveBeenCalledTimes(1);
    expect(playSound).not.toHaveBeenCalled();
});

it('offers no vibration on an iPad', () => {
    expect(load().SIGNAL_MODES).toEqual(['off', 'sound', 'vibration', 'both']);
    jest.spyOn(Platform as { isPad: boolean }, 'isPad', 'get').mockReturnValue(true);
    expect(load().SIGNAL_MODES).toEqual(['off', 'sound']);
    jest.restoreAllMocks();
});
