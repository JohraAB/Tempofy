import { useWindowDimensions } from 'react-native';

/** Whether the text is so large that things beside each other should be under each other. */
export const useLargeText = (): boolean => useWindowDimensions().fontScale > 1.3;
