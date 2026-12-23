import { useWindowDimensions } from 'react-native';

/** Whether the window is so low, as on a phone on its side, that what matters most has to come first. */
export const useLowWindow = (): boolean => useWindowDimensions().height < 480;
