import { Platform } from 'react-native';
import { duckOthers, isDuckingAvailable, restoreOthers } from '../../modules/expo-audio-activity';
import { Fader } from '../engine/engine';

// Spotify has no volume for other apps to set and no fade. What a phone does
// offer is to play other apps more quietly for a moment, as it does for a
// spoken direction; the engine uses that around a change.

/**
 * Android turns the sound down in 500 ms and that is fixed; the rest is for the
 * call to get there. iOS documents no time. About a second is expected: to be
 * tuned by ear on a phone.
 */
const LEAD_MS = Platform.OS === 'ios' ? 1200 : 700;

/** Undefined where the phone, or a build from before this, cannot do it: the engine then changes tracks without a fade. */
export const spotifyFader: Fader | undefined = isDuckingAvailable
    ? { leadMs: LEAD_MS, lower: () => duckOthers(), raise: restoreOthers }
    : undefined;
