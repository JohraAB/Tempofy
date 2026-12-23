import { useEffect } from 'react';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
// One file per weight, imported by its own path: the packages' index files
// would put every weight in the app.
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { SpaceGrotesk_500Medium } from '@expo-google-fonts/space-grotesk/500Medium';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';

// The splash screen stays up until the fonts are there, so no text is seen
// changing font. Rejects when the splash screen is already gone, which is fine.
SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * Loads the app's fonts. True once the app can be shown: when they are loaded,
 * or when loading failed, because the system font is better than no app.
 */
export const useAppFonts = (): boolean => {
    const [loaded, error] = useFonts({
        Inter_400Regular,
        Inter_500Medium,
        Inter_600SemiBold,
        SpaceGrotesk_500Medium,
        SpaceGrotesk_700Bold,
    });
    const ready = loaded || error !== null;

    useEffect(() => {
        if (error) {
            console.log('fonts failed to load', error.message);
        }
    }, [error]);

    useEffect(() => {
        if (ready) {
            SplashScreen.hideAsync().catch(() => {});
        }
    }, [ready]);

    return ready;
};
