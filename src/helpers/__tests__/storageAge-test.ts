import { storageAge } from '../storageAge';

/** The files on the phone, with the times of each. */
const mockFiles = new Map<string, { creationTime?: number | null; modificationTime?: number | null }>();
let mockBroken = false;

jest.mock('expo-file-system', () => {
    class Entry {
        path: string;

        constructor(...parts: (string | Entry)[]) {
            this.path = parts.map(part => (typeof part === 'string' ? part : part.path)).join('/');
        }

        get exists() {
            return [...mockFiles.keys()].some(path => path === this.path || path.startsWith(`${this.path}/`));
        }

        info() {
            return { exists: this.exists, ...mockFiles.get(this.path) };
        }
    }
    class Directory extends Entry {
        get parentDirectory(): Directory {
            return new Directory(this.path.split('/').slice(0, -1).join('/'));
        }

        list() {
            if (mockBroken) throw new Error('No permission');
            const names = [...mockFiles.keys()].filter(path => path.startsWith(`${this.path}/`)).map(path => path.slice(this.path.length + 1).split('/')[0]);
            return [...new Set(names)].map(name => new Directory(this, name));
        }
    }
    class File extends Entry {}
    return { Directory, File, Paths: { get document() { return new Directory('/app/Documents'); } } };
});

const NOW = 1_800_000_000_000;
const IOS = '/app/Library/Application Support/com.example.app/RCTAsyncLocalStorage_V1';

beforeEach(() => {
    mockFiles.clear();
    mockBroken = false;
});

describe('storageAge', () => {
    it('is how long ago the storage was made on an iPhone, whatever was written since', () => {
        mockFiles.set('/app/Library/Application Support/Google/Measurement', { creationTime: NOW - 9000 });
        mockFiles.set(IOS, { creationTime: NOW - 5000, modificationTime: NOW - 10 });
        expect(storageAge(NOW)).toBe(5000);
    });

    it('is told by the oldest file of the storage on Android, where only the last change may be known', () => {
        mockFiles.set('/app/databases/RKStorage', { creationTime: null, modificationTime: NOW - 10 });
        mockFiles.set('/app/databases/RKStorage-journal', { creationTime: null, modificationTime: NOW - 7000 });
        mockFiles.set('/app/databases/other.db', { modificationTime: NOW - 9000 });
        expect(storageAge(NOW)).toBe(7000);
    });

    it('cannot be told without a storage, without a time, or when the phone refuses', () => {
        expect(storageAge(NOW)).toBeNull();
        mockFiles.set(IOS, { creationTime: null });
        expect(storageAge(NOW)).toBeNull();
        mockFiles.set(IOS, { creationTime: 0 });
        expect(storageAge(NOW)).toBeNull();
        mockFiles.set(IOS, { creationTime: NOW - 5000 });
        mockBroken = true;
        expect(storageAge(NOW)).toBeNull();
    });
});
