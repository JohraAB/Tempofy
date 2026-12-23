import React, { useContext } from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { onValue } from '@react-native-firebase/database';
import { TempoContext, TempoContextProvider, toTempoMap } from '../TempoContext';

jest.mock('@react-native-firebase/database', () => ({
    getDatabase: jest.fn(() => ({})),
    ref: jest.fn(() => ({})),
    onValue: jest.fn(),
}));

type Snapshot = { val: () => unknown };

const mockedOnValue = onValue as unknown as jest.Mock;

const setup = async () => {
    const unsubscribe = jest.fn();
    mockedOnValue.mockReturnValue(unsubscribe);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <TempoContextProvider>{children}</TempoContextProvider>
    );
    const rendered = await renderHook(() => useContext(TempoContext), { wrapper });
    const [, onSnapshot, onError] = mockedOnValue.mock.calls[0] as [unknown, (snapshot: Snapshot) => void, (error: Error) => void];
    return { ...rendered, onSnapshot, onError, unsubscribe };
};

describe('TempoContext', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('is loading until the tempo data arrives', async () => {
        const { result, onSnapshot } = await setup();
        expect(result.current.loading).toBe(true);

        const data = { a: { tempo: 120, updatedAt: '2026-01-01', updatedBy: 'user' } };
        await act(async () => {
            onSnapshot({ val: () => data });
        });

        expect(result.current.loading).toBe(false);
        expect(result.current.allTempos).toEqual(data);
        expect(result.current.loadError).toBeUndefined();
    });

    it('treats an empty database (a null snapshot) as no tempos', async () => {
        const { result, onSnapshot } = await setup();

        await act(async () => {
            onSnapshot({ val: () => null });
        });

        expect(result.current.loading).toBe(false);
        expect(result.current.allTempos).toEqual({});
    });

    it('stops loading and says why when the data cannot be loaded', async () => {
        const { result, onError } = await setup();

        await act(async () => {
            onError(new Error('permission denied'));
        });

        expect(result.current.loading).toBe(false);
        expect(result.current.loadError).toBe('permission denied');
        expect(result.current.allTempos).toEqual({});
    });

    it('stops listening when it goes away', async () => {
        const { unmount, unsubscribe } = await setup();

        await unmount();

        expect(unsubscribe).toHaveBeenCalledTimes(1);
    });
});

describe('toTempoMap', () => {
    it('keeps an object and replaces anything else with no tempos', () => {
        const data = { a: { tempo: 120, updatedAt: '2026-01-01', updatedBy: 'user' } };

        expect(toTempoMap(data)).toBe(data);
        expect(toTempoMap(null)).toEqual({});
        expect(toTempoMap(undefined)).toEqual({});
        expect(toTempoMap('text')).toEqual({});
        expect(toTempoMap([1, 2])).toEqual({});
    });
});
