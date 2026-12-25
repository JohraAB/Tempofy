import { Platform, StyleSheet } from "react-native";
import { Edge, SafeAreaProvider, SafeAreaView, initialWindowMetrics } from "react-native-safe-area-context";
import { AppContextProvider} from './src/context/SpotifyContext';
import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AuthenticateScreen } from './src/screens/Authenticate';
import { PremiumRequiredScreen } from './src/screens/PremiumRequired';
import { WelcomeScreen } from './src/screens/Welcome';
import { PlaylistScreen } from './src/screens/Playlist';
import { NowPlayingBar } from './src/components/NowPlayingBar';
import { RemoteControl } from './src/components/remote/RemoteControl';
import { TrackScreen } from './src/screens/Tracks';
import { TempoScreen } from './src/screens/Tempo';
import { SettingsContextProvider } from './src/context/SettingsContext';
import { SetupsContextProvider } from './src/context/SetupsContext';
import { TagsContextProvider } from './src/context/TagsContext';
import { TempoContextProvider } from './src/context/TempoContext';
import { NowPlayingContextProvider } from './src/context/NowPlayingContext';
import { RemoteContextProvider } from './src/context/RemoteContext';
import { navigationRef } from './src/navigation';
import { colors } from './src/theme';
import { useAppFonts } from './src/theme/fonts';
import { WatchBridge } from './src/watch/WatchBridge';
import { useKeepAwake } from 'expo-keep-awake';
import { SettingScreen } from './src/screens/Settings';
import { PlayerScreen } from './src/screens/Player';
import { TeacherScreen } from './src/screens/Teacher';
import { ClassClock } from './src/components/teacher/ClassClock';
import { RemoteScreen } from './src/screens/Remote';
import { RestPatternScreen } from './src/screens/RestPattern';
import { TempoPatternScreen } from './src/screens/TempoPattern';
import { SetupsScreen } from './src/screens/Setups';
import { SaveSetupScreen } from './src/screens/SaveSetup';
import { ChangeSetupScreen } from './src/screens/ChangeSetup';
import { TagTracksScreen } from './src/screens/TagTracks';
import { YourTagsScreen } from './src/screens/YourTags';
import { ChangeTagScreen } from './src/screens/ChangeTag';
import { withoutTouchedText } from './src/helpers/crashReports';
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';

// Crash reporting. The DSN comes from the Expo config (extra.sentryDsn, see
// app.config.js). Sentry is off in development and when no DSN is configured.
const configuredDsn: unknown = Constants.expoConfig?.extra?.sentryDsn;
const sentryDsn = typeof configuredDsn === 'string' && configuredDsn !== '' ? configuredDsn : undefined;

Sentry.init({
    dsn: sentryDsn,
    enabled: !__DEV__ && !!sentryDsn,
    beforeBreadcrumb: withoutTouchedText,
});

const Stack = createNativeStackNavigator();

const NavigationTheme = {
    ...DarkTheme,
    dark: true,
    colors: {
        ...DarkTheme.colors,
        background: colors.ground,
        card: colors.ground,
        primary: colors.primary,
    },
};

// On Android the screens clear the status bar and the sides themselves, so only
// the bottom is cleared here.
const SAFE_EDGES: readonly Edge[] = Platform.OS === 'android'
    ? ['bottom']
    : ['top', 'right', 'bottom', 'left'];

function App() {
    useKeepAwake();
    const fontsReady = useAppFonts();

    if (!fontsReady) {
        return null;
    }

    // The safe area is cleared here for the screens and for the mini-player
    // under them. The inner provider measures again inside it, so a screen
    // that asks for the safe area does not add the same space twice.
    return (
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
            <SafeAreaView edges={SAFE_EDGES} style={styles.container}>
                <SafeAreaProvider>
                    <Providers>
                        <NavigationContainer ref={navigationRef} theme={NavigationTheme}>
                            <NavigationRoutes />
                        </NavigationContainer>
                        <NowPlayingBar />
                        <ClassClock />
                        <WatchBridge />
                        <AuthenticateScreen />
                        <PremiumRequiredScreen />
                        <RemoteControl />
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
        backgroundColor: colors.ground,
    }
});

type Props = {
    children: React.ReactNode;
}

const Providers = (props: Props) => (
    <AppContextProvider>
        <SettingsContextProvider>
            <TempoContextProvider>
                <TagsContextProvider>
                    <NowPlayingContextProvider>
                        <SetupsContextProvider>
                            <RemoteContextProvider>
                                {props.children}
                            </RemoteContextProvider>
                        </SetupsContextProvider>
                    </NowPlayingContextProvider>
                </TagsContextProvider>
            </TempoContextProvider>
        </SettingsContextProvider>
    </AppContextProvider>
)

// Every screen draws its own header.
const NavigationRoutes = () => (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Home" component={WelcomeScreen} />
        <Stack.Screen name="Playlist" component={PlaylistScreen} />
        {/* No swipe back: dragging the tempo slider near the edge of the screen would leave it. */}
        <Stack.Screen name="Tracks" component={TrackScreen} options={{ gestureEnabled: false }} />
        <Stack.Screen name="Player" component={PlayerScreen} options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="Teacher" component={TeacherScreen} options={{ animation: 'fade' }} />
        <Stack.Screen name="Tempo" component={TempoScreen} />
        <Stack.Screen name="TempoPattern" component={TempoPatternScreen} />
        <Stack.Screen name="RestPattern" component={RestPatternScreen} />
        <Stack.Screen name="Setups" component={SetupsScreen} />
        <Stack.Screen name="SaveSetup" component={SaveSetupScreen} />
        <Stack.Screen name="ChangeSetup" component={ChangeSetupScreen} />
        <Stack.Screen name="TagTracks" component={TagTracksScreen} />
        <Stack.Screen name="YourTags" component={YourTagsScreen} />
        <Stack.Screen name="ChangeTag" component={ChangeTagScreen} />
        <Stack.Screen name="Settings" component={SettingScreen} />
        <Stack.Screen name="Remote" component={RemoteScreen} />
    </Stack.Navigator>
);
