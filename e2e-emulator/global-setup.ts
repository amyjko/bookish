import {
    resetAuth,
    resetFirestore,
    resetStorage,
} from '../src/tests/support/emulator';

/**
 * Start every run from empty emulators, so the suite passes the same way on
 * a second run against long-lived emulators as on a fresh start.
 */
export default async function globalSetup() {
    await resetFirestore();
    await resetAuth();
    await resetStorage();
}
