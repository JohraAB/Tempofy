import { Directory, File, Paths } from 'expo-file-system';

// How long ago the app was first started on this phone, told by the place where
// AsyncStorage keeps its data. That is made the first time anything is read
// from it, and stays when the app is updated. It is the only trace of somebody
// who used a version that stored nothing until a setting was changed.

const IOS_FOLDER = 'RCTAsyncLocalStorage_V1';
/** The second one can be there too, and keeps an earlier time when the first is written to. */
const ANDROID_FILES = ['RKStorage', 'RKStorage-journal'];

const places = (): (Directory | File)[] => {
    // The app's own folder, next to where its documents are.
    const root = Paths.document.parentDirectory;
    const support = new Directory(root, 'Library', 'Application Support');
    const databases = new Directory(root, 'databases');
    return [
        // In a folder with the name of the app's bundle identifier.
        ...(support.exists ? support.list() : [])
            .filter((entry): entry is Directory => entry instanceof Directory)
            .map(entry => new Directory(entry, IOS_FOLDER)),
        ...(databases.exists ? ANDROID_FILES.map(name => new File(databases, name)) : []),
    ];
};

/** In ms; null when it cannot be told. Only of use after AsyncStorage has been read. */
export function storageAge(now = Date.now()): number | null {
    try {
        const times = places().filter(place => place.exists).flatMap((place) => {
            const { creationTime, modificationTime } = place.info();
            return [creationTime, modificationTime].filter((time): time is number => typeof time === 'number' && time > 0);
        });
        return times.length > 0 ? now - Math.min(...times) : null;
    } catch {
        return null;
    }
}
