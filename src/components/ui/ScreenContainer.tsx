import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Edge, SafeAreaView } from 'react-native-safe-area-context';
import { MAX_CONTENT_WIDTH, colors, spacing } from '../../theme';

export interface ScreenContainerProps {
    children: React.ReactNode;
    /** Stays at the top while the content scrolls, such as a ScreenHeader. */
    header?: React.ReactNode;
    /** Stays at the bottom while the content scrolls, such as the button that ends the screen. */
    footer?: React.ReactNode;
    /**
     * Lets the content scroll when it does not fit, which it may not with
     * large text or in landscape. False for a screen that is a list.
     */
    scroll?: boolean;
    /** Space at the sides, and a widest width. False for a list, whose rows go edge to edge. */
    padded?: boolean;
    /** For a screen with a field further down: it stays in sight above the keyboard. */
    clearsKeyboard?: boolean;
    edges?: readonly Edge[];
    contentStyle?: StyleProp<ViewStyle>;
}

const ALL_EDGES: readonly Edge[] = ['top', 'right', 'bottom', 'left'];

/** The ground of a screen, kept clear of the notch and the home indicator. */
export const ScreenContainer = ({
    children,
    header,
    footer,
    scroll = true,
    padded = true,
    clearsKeyboard = false,
    edges = ALL_EDGES,
    contentStyle,
}: ScreenContainerProps) => {
    const content = [styles.content, padded && styles.padded, contentStyle];
    const screen = (
        <SafeAreaView edges={edges} style={styles.screen}>
            {header}
            {scroll ? (
                <ScrollView
                    contentContainerStyle={content}
                    keyboardShouldPersistTaps="handled"
                    alwaysBounceVertical={false}
                    // iOS makes the room itself, and scrolls to the field.
                    automaticallyAdjustKeyboardInsets={clearsKeyboard}
                >
                    {children}
                </ScrollView>
            ) : (
                <View style={[styles.fill, content]}>{children}</View>
            )}
            {footer}
        </SafeAreaView>
    );
    // Android draws the keyboard over the app. In a lower list it scrolls to the field.
    return clearsKeyboard && Platform.OS === 'android'
        ? <KeyboardAvoidingView behavior="padding" style={styles.screen}>{screen}</KeyboardAvoidingView>
        : screen;
};

const styles = StyleSheet.create({
    screen: { backgroundColor: colors.ground, flex: 1 },
    fill: { flex: 1 },
    content: { flexGrow: 1 },
    padded: {
        alignSelf: 'center',
        maxWidth: MAX_CONTENT_WIDTH,
        paddingBottom: spacing.lg,
        paddingHorizontal: spacing.xl,
        width: '100%',
    },
});
