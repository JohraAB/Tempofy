import { withoutTouchedText } from '../crashReports';

// As Sentry makes them, for a press on a tag.
const path = [{ name: 'AppText', label: 'Blues/Jazz' }, { label: 'Night Signal' }, { name: 'TagButton', element: 'Pressable', file: 'TagButton.tsx', label: 'Blues/Jazz, on 3' }];
const touch = { category: 'touch', type: 'user', level: 'info' as const, message: 'Touch event within element: Blues/Jazz', data: { path } };
const rage = {
    category: 'ui.multiClick',
    type: 'default',
    message: 'Blues/Jazz',
    data: { clickCount: 3, metric: true, route: 'Tempo', node: { id: 0, tagName: 'AppText', textContent: '', attributes: { 'sentry-label': 'Blues/Jazz' } }, path },
};

it.each([['a touch', touch], ['several touches', rage]])('leaves only the names of the components of %s', (_, breadcrumb) => {
    const kept = withoutTouchedText(breadcrumb);
    expect(kept).toEqual({ ...breadcrumb, message: 'Touch in AppText', data: { path: [{ name: 'AppText' }, { name: 'TagButton' }] } });
    expect(JSON.stringify(kept)).not.toMatch(/Blues|Night/);
});

it('says nothing of what was touched when no component has a name', () => {
    expect(withoutTouchedText({ ...touch, data: { path: [{ label: 'Blues' }] } })).toMatchObject({ message: 'Touch in the app', data: { path: [] } });
    expect(withoutTouchedText({ ...touch, data: undefined }).message).toBe('Touch in the app');
});

it('leaves everything else as it is', () => {
    const log = { category: 'console', message: 'queue next failed' };
    expect(withoutTouchedText(log)).toBe(log);
    const plain = { message: 'x' };
    expect(withoutTouchedText(plain)).toBe(plain);
});
