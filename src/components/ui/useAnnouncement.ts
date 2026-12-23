import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Has the screen reader say something that appeared on its own. Android does
 * that by itself for a view with accessibilityLiveRegion; iOS needs asking.
 */
export const useAnnouncement = (message: string) => {
    useEffect(() => {
        if (Platform.OS === 'ios' && message !== '') {
            AccessibilityInfo.announceForAccessibility(message);
        }
    }, [message]);
};
