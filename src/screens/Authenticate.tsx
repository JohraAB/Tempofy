import React, { useContext, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { NowPlayingContext } from '../context/NowPlayingContext';
import { AppContext } from '../context/SpotifyContext';
import { BpmCounter } from '../components/BpmCounter';
import { ConnectView } from '../components/connect/ConnectView';
import { ConnectingView } from '../components/connect/ConnectingView';
import { useSpotifySignIn } from '../components/connect/useSpotifySignIn';
import { FullScreenModal } from '../components/ui';

// Covers the app when the user has to sign in from somewhere else than the
// Welcome screen: after signing out, wherever they were. It also shows what
// went wrong with Spotify, over any screen.
export const AuthenticateScreen = () => {
    const { isConnected, userPressedConnected, setUserPressedConnected, error, errorKind, clearError } = useContext(AppContext);
    const { reconnect } = useContext(NowPlayingContext);
    const { connecting, connect, openAgain, cancel } = useSpotifySignIn();
    const [visible, setVisible] = useState(false);
    const [counting, setCounting] = useState(false);
    const alertVisibleRef = useRef(false);

    // The way out: the user decided not to connect now. A sign-in that is
    // still open is given up, so nothing is left waiting for it.
    const close = () => {
        if (connecting) {
            cancel();
        }
        setUserPressedConnected(false);
    };

    // Android's back button.
    const onBack = () => {
        if (counting) {
            setCounting(false);
        } else {
            close();
        }
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            setVisible(!isConnected && userPressedConnected);
            setCounting(false);
        }, 500);
        return () => clearTimeout(timer);
    }, [isConnected, userPressedConnected]);

    useEffect(() => {
        if (error && !alertVisibleRef.current) {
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
                Alert.alert('Spotify isn\'t connected', 'Open Spotify to start playing, then come back — Tempofy reconnects automatically.', connectionButtons, { onDismiss: dismiss });
            } else {
                Alert.alert('Could not connect to Spotify', error, [{ text: 'OK', onPress: dismiss }], { onDismiss: dismiss });
            }
        }
    }, [error, errorKind, clearError, reconnect]);

    const content = () => {
        // Signed in: this is on its way out, and must not offer to connect again.
        if (connecting || isConnected) return <ConnectingView onOpenAgain={openAgain} onCancel={cancel} />;
        if (counting) return <BpmCounter onBack={() => setCounting(false)} />;
        return <ConnectView onConnect={connect} onTapTempo={() => setCounting(true)} onClose={close} />;
    };

    return (
        <FullScreenModal visible={visible} onRequestClose={onBack}>
            {content()}
        </FullScreenModal>
    );
};
