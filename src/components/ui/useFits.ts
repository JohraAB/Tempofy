import { useWindowDimensions } from 'react-native';

/**
 * Whether a line that takes `needed` points at normal text size fits beside
 * `margins` points of the window. For rows where wrapping by content would let
 * what is under them jump whenever a word or a number changes.
 */
export const useFits = (needed: number, margins: number): boolean => {
    const { width, fontScale } = useWindowDimensions();
    return needed * fontScale <= width - margins;
};
