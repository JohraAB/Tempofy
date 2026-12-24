import { Dimensions, Platform, useWindowDimensions } from 'react-native';

/** How far the close, minimise and full-screen buttons of a window reach from its left edge, and a little more. */
const CONTROLS_WIDTH = 76;

/**
 * The space to keep free at the start of a header. An iPad draws the buttons
 * of a window over the app, in its top left corner, when it does not fill the
 * screen, and the safe area says nothing about them. 0 everywhere else.
 */
export const useWindowControls = (): number => {
    const { width, height } = useWindowDimensions();
    if (Platform.OS !== 'ios' || !Platform.isPad) return 0;
    const screen = Dimensions.get('screen');
    // Not width with width: when it turns, one can be known before the other.
    const fills = Math.min(width, height) >= Math.min(screen.width, screen.height) && Math.max(width, height) >= Math.max(screen.width, screen.height);
    return fills ? 0 : CONTROLS_WIDTH;
};
