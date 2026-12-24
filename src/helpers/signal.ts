import { Platform, Vibration } from 'react-native';
import { Asset } from 'expo-asset';
import { isDuckingAvailable, playSound } from '../../modules/expo-audio-activity';
import { SignalMode } from './types';

const tones = Asset.fromModule(require('../../assets/signal.wav'));

/** Two of them. An iPhone knows one length, and the numbers are when they start. */
const VIBRATIONS = Platform.OS === 'ios' ? [0, 700] : [0, 250, 200, 250];

/** What this phone can do. An iPad cannot vibrate; sound needs a build that can turn Spotify down. */
export const SIGNAL_MODES: readonly SignalMode[] = [
    'off',
    ...(isDuckingAvailable ? ['sound' as const] : []),
    ...(Platform.OS === 'ios' && Platform.isPad ? [] : ['vibration' as const, ...(isDuckingAvailable ? ['both' as const] : [])]),
];

/** A choice that came with a backup from another device: as much of it as works here. */
export const usableSignal = (mode: SignalMode): SignalMode => {
    if (SIGNAL_MODES.includes(mode)) {
        return mode;
    }
    return SIGNAL_MODES.find(one => mode === 'both' && one !== 'off') ?? 'off';
};

const withSound = (mode: SignalMode) => mode === 'sound' || mode === 'both';

/** Has the tones ready as a file, so that they come at once when they are needed. */
export const prepareSignal = async (mode: SignalMode): Promise<string | null> => {
    if (!withSound(mode)) {
        return null;
    }
    if (!tones.localUri) {
        await tones.downloadAsync();
    }
    return tones.localUri;
};

/** Tells that the timer is about to stop, start or change the music. */
export const giveSignal = async (chosen: SignalMode): Promise<void> => {
    const mode = usableSignal(chosen);
    if (mode === 'vibration' || mode === 'both') {
        Vibration.vibrate(VIBRATIONS);
    }
    try {
        const uri = await prepareSignal(mode);
        if (uri) {
            playSound(uri);
        }
    } catch (err) {
        console.log('could not play the signal', err);
    }
};
