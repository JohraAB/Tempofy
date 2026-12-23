import { useLayoutEffect } from 'react';

interface HeaderNavigation {
    setOptions: (options: { headerShown: boolean }) => void;
}

/** For a screen that draws its own ScreenHeader: hides the navigator's bar. */
export const useOwnHeader = (navigation: HeaderNavigation) => {
    useLayoutEffect(() => {
        navigation.setOptions({ headerShown: false });
    }, [navigation]);
};
