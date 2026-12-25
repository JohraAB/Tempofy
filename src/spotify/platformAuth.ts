import { Auth } from '@wwdrew/expo-spotify-sdk';
import type { SessionAuth } from './session';

/** How the session signs in on this platform: the SDK as it is. Android has its own, in platformAuth.android.ts. */
export const platformAuth: SessionAuth = Auth;
