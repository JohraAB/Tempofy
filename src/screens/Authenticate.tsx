import React, { useContext, useEffect, useRef, useState } from 'react';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { AppContext} from '../context/SpotifyContext';
import { StyleSheet, Alert, Modal, Image, View } from "react-native";
import { Button, Text } from '@rneui/themed';
import { TempoContext } from '../context/TempoContext';
import { Background } from '../components/Background';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';

export const AuthenticateScreen = () => {
    const { isConnected, userPressedConnected, setUserPressedConnected, authenticate, authenticating, cancelAuthenticate, error, errorKind, clearError, reconnect } = useContext(AppContext);
    const {loading} = useContext(TempoContext);
    const [visible, setVisible] = useState(false);
    const alertVisibleRef = useRef(false);

    // The button spins while Spotify's sign-in is open (`authenticating`), and
    // stops however that ends: signed in, cancelled or failed.
    const handleClick = () => {
        authenticate();
        logEvent(getAnalytics(),'connect_spotify');
    }

    // The way out: the user decided not to connect now. A sign-in that is
    // still open is given up, so the button is not left spinning.
    const handleClose = () => {
        if(authenticating) {
            cancelAuthenticate();
        }
        setUserPressedConnected(false);
    }

    useEffect(() => {
        const timer = setTimeout(() => {
            setVisible(!isConnected && userPressedConnected);
        },500);
        return () => clearTimeout(timer);
    },[isConnected, userPressedConnected])

    useEffect(() => {
        if(error && !alertVisibleRef.current) {
            alertVisibleRef.current = true;
            const dismiss = () => {
                alertVisibleRef.current = false;
                clearError();
            };
            if (errorKind === 'connection') {
                const connectionButtons = [
                    { text: 'Cancel', style: 'cancel' as const, onPress: dismiss },
                    { text: 'Open Spotify', onPress: () => { dismiss(); reconnect(); } },
                ];
                Alert.alert('Spotify isn\'t connected', 'Open Spotify to start playing, then come back — Tempofy reconnects automatically.', connectionButtons, { onDismiss: dismiss })
            } else {
                Alert.alert('Could not connect to Spotify', error, [{ text: 'OK', onPress: dismiss }], { onDismiss: dismiss })
            }
        }
    },[error, errorKind, clearError, reconnect])

    return (
        <Modal
            animationType="slide"
            presentationStyle="overFullScreen"
            supportedOrientations={["portrait","landscape"]}
            visible={visible}
            onRequestClose={handleClose}
        >
            <Background style={styles.container}>
                <View style={styles.top}>
                    <Image
                        style={styles.logo}
                        source={require('../../assets/transparent-icon.png')}
                    />
                </View>
                <View style={styles.center}>
                    <Text h1>Tempofy</Text>
                    {!isConnected &&
                    <Button 
                        onPress={handleClick} 
                        loading={authenticating} 
                        disabled={authenticating} 
                        title="Connect to Spotify"
                        icon={{
                            name: 'spotify',
                            type: 'font-awesome'
                        }}
                        iconRight
                    />
                    }
                    {!isConnected &&
                    <Button
                        onPress={handleClose}
                        title="Not now"
                        type="clear"
                    />
                    }
                    <Text>{loading ? "Downloading tempo..." : ""}</Text>
                </View>
                <View style={styles.bottom}>
                    <Text>{Constants.expoConfig?.version} - {Constants.nativeAppVersion} ({Updates.channel})</Text>
                    <Text>{Updates.updateId}</Text>
                </View>
            </Background>
        </Modal>
    );
}

const styles = StyleSheet.create({
    container: {
        justifyContent: 'space-evenly',
        alignItems:'center',
    },
    top: {
        flex: 2,
        justifyContent: 'space-evenly',
    },
    logo: {
        width: 150,
        height: 150,
    },
    center: {
        flex: 2,
        alignItems:'center',
        justifyContent: 'space-evenly',
    },
    bottom: {
        flex: 0,
        alignItems:'center',
    }
});
