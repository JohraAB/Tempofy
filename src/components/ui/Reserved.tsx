import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';

export interface ReservedProps {
    /** When not, it keeps its room and cannot be seen, pressed or read out. */
    shown: boolean;
    children: React.ReactNode;
    style?: StyleProp<ViewStyle>;
}

/** Keeps the room of something that comes and goes, so that nothing moves under a finger. */
export const Reserved = ({ shown, children, style }: ReservedProps) => (
    <View
        pointerEvents={shown ? 'auto' : 'none'}
        accessibilityElementsHidden={!shown}
        importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
        style={[style, !shown && { opacity: 0 }]}
    >
        {children}
    </View>
);
