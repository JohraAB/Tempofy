import React from 'react';
import { View } from 'react-native';
import { MaterialDesignIcons, MaterialDesignIconsIconName } from '@react-native-vector-icons/material-design-icons';
import { ColorName, colors } from '../../theme';

export type IconName = MaterialDesignIconsIconName;

export interface IconProps {
    name: IconName;
    size?: number;
    color?: ColorName;
}

/** A decorative icon. Screen readers skip it: the control around it has the label. */
export const Icon = ({ name, size = 24, color = 'text' }: IconProps) => (
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <MaterialDesignIcons name={name} size={size} color={colors[color]} allowFontScaling={false} />
    </View>
);
