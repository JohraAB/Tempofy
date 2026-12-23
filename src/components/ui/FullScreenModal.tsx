import React from 'react';
import { Modal } from 'react-native';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';

export interface FullScreenModalProps {
    visible: boolean;
    /** Android's back button. */
    onRequestClose: () => void;
    children: React.ReactNode;
}

/**
 * A screen on top of the app. A Modal is a window of its own, so it needs its
 * own safe area; ScreenContainer inside it then works as on any screen. It
 * starts from the phone's own insets, because the provider shows nothing until
 * it has some.
 */
export const FullScreenModal = ({ visible, onRequestClose, children }: FullScreenModalProps) => (
    <Modal
        animationType="slide"
        presentationStyle="overFullScreen"
        supportedOrientations={['portrait', 'landscape']}
        visible={visible}
        onRequestClose={onRequestClose}
    >
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>{children}</SafeAreaProvider>
    </Modal>
);
