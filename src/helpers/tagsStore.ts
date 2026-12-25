import { getDatabase, onValue, ref, update } from '@react-native-firebase/database';
import { Changes, toKey } from './tagsSync';

// The tags of a user in Firebase. They stay there when the user
// disconnects. Without Firebase the tags are on the phone only. Errors are not
// logged, as they can name what was sent.

const tagsRef = (userId: string) => ref(getDatabase(), `tags/${toKey(userId)}`);

/** Gives what is stored now, and again when it changes. Without a network that waits. */
export const watchTags = (userId: string, onChange: (stored: unknown) => void): (() => void) => {
    try {
        return onValue(tagsRef(userId), snapshot => onChange(snapshot.val()), () => {});
    } catch {
        return () => {};
    }
};

/** Done when the database has them. Without a network that waits. */
export const sendChanges = async (userId: string, changes: Changes): Promise<void> => {
    await update(tagsRef(userId), changes);
};
