import React, { useContext } from "react";
import { FlatList, View, Alert } from "react-native";
import { ListItem, Button } from '@rneui/themed';
import { SettingsContext } from "../context/SettingsContext";
import { AppContext } from "../context/SpotifyContext";
import { snapRestLength } from "../engine/patterns";

export const SettingScreen = () => {
    const {
        introSkipTime, setIntroSkipTime,
        outroSkipTime, setOutroSkipTime,
        restPattern, setRestPattern,
        bpmRange, setBpmRange
    } = useContext(SettingsContext);
    const { isConnected, remoteConnected, authenticate, disconnect, reconnect } = useContext(AppContext);

    const onDisconnect = () => {
        Alert.alert(
            'Disconnect Spotify?',
            'You will need to reconnect to keep using Tempofy.',
            [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Disconnect', style: 'destructive', onPress: () => { disconnect(); } },
            ],
        );
    };

    // `scale` is the multiplier between the value shown in the input and the
    // stored value. Times are entered in seconds but stored in ms (scale 1000);
    // the BPM range is a raw number (scale 1). `min` is the lowest accepted
    // value, in displayed units — it stops negative/zero entries that would
    // break playback (negative timeouts, an empty/inverted BPM filter window).
    const settings = [
        {
            key: 'introSkipTime',
            name: 'Intro skip time',
            value: introSkipTime,
            dispatch: setIntroSkipTime,
            scale: 1000,
            unit: 'sec',
            min: 0
        },
        {
            key: 'outroSkipTime',
            name: 'Outro skip time',
            value: outroSkipTime,
            dispatch: setOutroSkipTime,
            scale: 1000,
            unit: 'sec',
            min: 0
        },
        {
            // One rest length, used every time. The rest pattern can hold up
            // to six; its editor comes with the rebuilt screens. A rest is 5
            // to 300 s in steps of 5, so what is typed is taken to the
            // nearest such length.
            key: 'pauseTime',
            name: 'Pause time',
            value: restPattern[0],
            dispatch: (value: number) => setRestPattern([snapRestLength(value)]),
            scale: 1000,
            unit: 'sec',
            min: 0
        },
        {
            key: 'bpmRange',
            name: 'BPM range',
            value: bpmRange,
            dispatch: setBpmRange,
            scale: 1,
            unit: 'bpm',
            min: 1
        }
    ];

    function numberWithCommas(input: string) {
        return parseFloat(input.replace(/,/g, '.'))
    }

    const onChange = (setting: any, input: string) => {
        const parsed = numberWithCommas(input);
        // Ignore non-numeric / empty input rather than storing NaN.
        if(isNaN(parsed)) {
            return;
        }
        const value = Math.max(parsed, setting.min) * setting.scale;
        setting.dispatch(value);
    }

    const renderItem = ({ item }:any) => (
        <ListItem bottomDivider >
            <ListItem.Content>
                <ListItem.Title>{item.name}</ListItem.Title>
            </ListItem.Content>
            <ListItem.Input
                keyboardType="decimal-pad"
                placeholder={(item.value/item.scale).toString()}
                onChangeText={(value: any) => onChange(item, value)}
            />
            <ListItem.Subtitle>{item.unit}</ListItem.Subtitle>
        </ListItem>
    )

    return (
        <View style={{ flex: 1 }}>
            <FlatList
                data={settings}
                renderItem={renderItem}
            />
            {!isConnected ? (
                // No token at all: log in.
                <Button
                    title="Connect to Spotify"
                    onPress={() => authenticate()}
                    icon={{ name: 'spotify', type: 'font-awesome' }}
                    iconRight
                    containerStyle={{ margin: 16 }}
                />
            ) : remoteConnected ? (
                // Logged in and App Remote attached: the only action left is logout.
                <Button
                    title="Disconnect Spotify"
                    type="outline"
                    onPress={onDisconnect}
                    containerStyle={{ margin: 16 }}
                />
            ) : (
                // Logged in but App Remote dropped — the user reads this as
                // "disconnected", so offer to reconnect, and keep logout reachable.
                <View style={{ margin: 16 }}>
                    <Button
                        title="Reconnect Spotify"
                        onPress={() => reconnect()}
                        icon={{ name: 'spotify', type: 'font-awesome' }}
                        iconRight
                    />
                    <Button
                        title="Disconnect Spotify"
                        type="clear"
                        onPress={onDisconnect}
                        containerStyle={{ marginTop: 8 }}
                    />
                </View>
            )}
        </View>
    )
}