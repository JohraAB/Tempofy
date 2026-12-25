import type { Breadcrumb } from '@sentry/react-native';

/** What Sentry calls a touch, and several on the same thing. */
const TOUCHES = ['touch', 'ui.multiClick'];

/**
 * A touch as it may leave the phone: which components it was in, by name.
 * Sentry also takes what they say, and that can be a tag of the user or the
 * title of a track. For `beforeBreadcrumb`.
 */
export const withoutTouchedText = (breadcrumb: Breadcrumb): Breadcrumb => {
    const { category, data } = breadcrumb;
    if (category === undefined || !TOUCHES.includes(category)) return breadcrumb;
    const path: readonly { name?: unknown }[] = Array.isArray(data?.path) ? data.path : [];
    const names = path.flatMap(({ name }) => (typeof name === 'string' ? [name] : []));
    return { ...breadcrumb, message: `Touch in ${names[0] ?? 'the app'}`, data: { path: names.map(name => ({ name })) } };
};
