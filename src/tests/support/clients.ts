/**
 * Firebase client SDK instances for emulator tests, one per simulated user,
 * so a single test can act as an owner, a collaborator, a stranger, and an
 * anonymous reader side by side, through the same SDK calls the app makes.
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
    connectAuthEmulator,
    getAuth,
    signInWithEmailAndPassword,
    type Auth,
} from 'firebase/auth';
import {
    connectFirestoreEmulator,
    getFirestore,
    terminate,
    type Firestore,
} from 'firebase/firestore';
import {
    connectStorageEmulator,
    getStorage,
    type FirebaseStorage,
} from 'firebase/storage';
import {
    connectFunctionsEmulator,
    getFunctions,
    type Functions,
} from 'firebase/functions';
import { BUCKET, EMULATOR_PORTS, PROJECT } from './ports';
import { TEST_PASSWORD, unique, type TestUser } from './emulator';

export type Client = {
    app: FirebaseApp;
    auth: Auth;
    db: Firestore;
    storage: FirebaseStorage;
    functions: Functions;
    close: () => Promise<void>;
};

const open: Client[] = [];

/** A fresh client, signed in as the given user, or anonymous if none. */
export async function clientFor(user?: TestUser): Promise<Client> {
    const app = initializeApp(
        { projectId: PROJECT, apiKey: 'fake-api-key', storageBucket: BUCKET },
        `test-${unique()}`,
    );
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://127.0.0.1:${EMULATOR_PORTS.auth}`, {
        disableWarnings: true,
    });
    const db = getFirestore(app);
    connectFirestoreEmulator(
        db,
        '127.0.0.1',
        parseInt(EMULATOR_PORTS.firestore),
    );
    const storage = getStorage(app);
    connectStorageEmulator(
        storage,
        '127.0.0.1',
        parseInt(EMULATOR_PORTS.storage),
    );
    const functions = getFunctions(app);
    connectFunctionsEmulator(
        functions,
        '127.0.0.1',
        parseInt(EMULATOR_PORTS.functions),
    );
    if (user) await signInWithEmailAndPassword(auth, user.email, TEST_PASSWORD);
    const client: Client = {
        app,
        auth,
        db,
        storage,
        functions,
        close: async () => {
            await terminate(db);
            await deleteApp(app);
        },
    };
    open.push(client);
    return client;
}

/** Close every client opened so far (call from afterAll). */
export async function closeClients() {
    await Promise.all(open.splice(0).map((c) => c.close()));
}

/** Expect a Firebase call to be refused by security rules. */
export async function denied(promise: Promise<unknown>) {
    let error: unknown = undefined;
    try {
        await promise;
    } catch (e) {
        error = e;
    }
    if (error === undefined)
        throw new Error('Expected permission-denied, but the call succeeded');
    const code = (error as { code?: string }).code ?? String(error);
    if (!/permission-denied|unauthorized/.test(code))
        throw new Error(`Expected permission-denied, got ${code}`, {
            cause: error,
        });
}

/** Expect a Firebase call to be allowed; rethrow with context if not. */
export async function allowed<T>(promise: Promise<T>): Promise<T> {
    try {
        return await promise;
    } catch (e) {
        throw new Error(
            `Expected the call to be allowed, got ${(e as { code?: string }).code ?? e}`,
            { cause: e },
        );
    }
}
