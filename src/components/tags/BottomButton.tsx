import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useCurrentRoute } from '../../navigation';
import { MAX_CONTENT_WIDTH, colors, spacing } from '../../theme';
import { Button, ButtonProps, useJustMoved } from '../ui';

/** The button that ends a screen, for the footer. What is given as children stands above it. */
export const BottomButton = ({ children, ...button }: ButtonProps & { children?: React.ReactNode }) => {
    // It lies where that of the screen that just closed was: a second tap there is not for this one.
    const justBack = useJustMoved(useCurrentRoute() ?? '');
    return (
        <View pointerEvents={justBack ? 'none' : 'auto'} style={styles.bar}>
            <View style={styles.content}>
                {children}
                <Button {...button} />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    bar: { borderTopColor: colors.raised, borderTopWidth: 1 },
    content: {
        alignSelf: 'center',
        gap: spacing.sm,
        maxWidth: MAX_CONTENT_WIDTH,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        width: '100%',
    },
});
