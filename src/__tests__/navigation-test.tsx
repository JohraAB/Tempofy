import React from 'react';
import { Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { navigationRef, useCurrentRoute } from '../navigation';

const Stack = createNativeStackNavigator<any>();
const Empty = () => null;
const Route = () => <Text>{`in front: ${useCurrentRoute()}`}</Text>;

const App = () => (
    <>
        <NavigationContainer ref={navigationRef}>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
                {['Tracks', 'Settings', 'Player'].map(name => <Stack.Screen key={name} name={name} component={Empty} />)}
            </Stack.Navigator>
        </NavigationContainer>
        <Route />
    </>
);

it('knows the screen in front from outside the navigator', async () => {
    await render(<App />);
    await act(async () => navigationRef.navigate('Player'));
    expect(screen.getByText('in front: Player')).toBeTruthy();
    await act(async () => navigationRef.goBack());
    expect(screen.getByText('in front: Tracks')).toBeTruthy();
});
