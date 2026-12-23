import { Platform, StyleSheet } from "react-native";
import { Edge, SafeAreaProvider, SafeAreaView, initialWindowMetrics } from "react-native-safe-area-context";
import { AppContextProvider} from './src/context/SpotifyContext';
import { QueueContextProvider} from './src/context/QueueContext';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AuthenticateScreen } from './src/screens/Authenticate';
import { PremiumRequiredScreen } from './src/screens/PremiumRequired';
import { WelcomeScreen } from './src/screens/Welcome';
import { PlaylistScreen } from './src/screens/Playlist';
import { NowPlayingBar } from './src/components/NowPlayingBar';
import { TrackScreen } from './src/screens/Tracks';
import { TempoScreen } from './src/screens/Tempo';
import { SettingsContextProvider } from './src/context/SettingsContext';
import { TempoContextProvider } from './src/context/TempoContext';
import { NowPlayingContextProvider } from './src/context/NowPlayingContext';
import { Icon, ThemeProvider } from '@rneui/themed';
import { theme } from './src/helpers/theme';
import { useAppFonts } from './src/theme/fonts';
import { useKeepAwake } from 'expo-keep-awake';
import { SettingScreen } from "./src/screens/Settings";
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';

// Crash reporting. The DSN comes from the Expo config (extra.sentryDsn, see
// app.config.js). Sentry is off in development and when no DSN is configured.
const configuredDsn: unknown = Constants.expoConfig?.extra?.sentryDsn;
const sentryDsn = typeof configuredDsn === 'string' && configuredDsn !== '' ? configuredDsn : undefined;

Sentry.init({
    dsn: sentryDsn,
    enabled: !__DEV__ && !!sentryDsn,
});

const Stack = createNativeStackNavigator();

const NavigationTheme = {
    ...DarkTheme,
    dark: true,
    colors: {
        ...DarkTheme.colors,
        background: theme.darkColors?.background ? theme.darkColors.background : '',
        card: theme.darkColors?.background ? theme.darkColors.background : '',
        primary: theme.darkColors?.primary ? theme.darkColors.primary : ''
    },
};

// On Android the navigator's own bar already makes room for the status bar and
// for what is at the sides, so only the bottom is cleared here; the screens
// that draw their own header clear the rest.
const SAFE_EDGES: readonly Edge[] = Platform.OS === 'android'
    ? ['bottom']
    : ['top', 'right', 'bottom', 'left'];

function App() {
    useKeepAwake();
    const fontsReady = useAppFonts();

    if (!fontsReady) {
        return null;
    }

    // The safe area is cleared here for the screens and for the bar under them. The inner provider measures again inside it, so a screen
    // that asks for the safe area does not add the same space twice.
    return (
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
            <SafeAreaView edges={SAFE_EDGES} style={styles.container}>
                <SafeAreaProvider>
                    <Providers>
                        <NavigationContainer theme={NavigationTheme}>
                            <NavigationRoutes />
                        </NavigationContainer>
                        <NowPlayingBar />
                        <AuthenticateScreen />
                        <PremiumRequiredScreen />
                    </Providers>
                </SafeAreaProvider>
            </SafeAreaView>
        </SafeAreaProvider>
    )
}

export default Sentry.wrap(App);

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: theme.darkColors?.background
    }
});

type Props = {
    children: React.ReactNode;
}

const Providers = (props: Props) => (
    <ThemeProvider theme={theme}>
        <AppContextProvider>
            <QueueContextProvider>
                <SettingsContextProvider>
                    <TempoContextProvider>
                        <NowPlayingContextProvider>
                            {props.children}
                        </NowPlayingContextProvider>
                    </TempoContextProvider>
                </SettingsContextProvider>
            </QueueContextProvider>
        </AppContextProvider>
    </ThemeProvider>
)

const NavigationRoutes = () => (
    <Stack.Navigator>
        <Stack.Screen 
            name="Home" 
            component={WelcomeScreen}
            options={({ navigation, route }) => ({
                title: 'Tempofy'
            })}
        />
        <Stack.Screen name="Playlist" component={PlaylistScreen} />
        <Stack.Screen
            name="Tracks"
            component={TrackScreen}
            options={({ navigation, route }) => ({
                // Disable swipe-back so dragging the full-width tempo slider near
                // the screen edge doesn't get hijacked into a navigation pop.
                gestureEnabled: false,
                headerRight: () => (
                    <Icon
                        name='settings'
                        onPress={() => navigation.navigate('Settings')}
                    />
                )
            })}
        />
        <Stack.Screen 
            name="Tempo" 
            component={TempoScreen} 
            options={({ navigation, route }) => ({
                headerRight: () => (
                    <Icon
                        name='settings'
                        onPress={() => navigation.navigate('Settings')}
                    />
                )
            })}
        />
        <Stack.Screen name="Settings" component={SettingScreen} />
    </Stack.Navigator>
)