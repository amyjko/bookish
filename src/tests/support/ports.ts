/**
 * Ports of the dedicated test emulators (see firebase.test.json). They are
 * offset from firebase.json's so the test suites never collide with other
 * emulator suites running on this machine. Shared by the Playwright emulator
 * suite and the vitest emulator project.
 */
export const EMULATOR_PORTS = {
    auth: '19099',
    firestore: '18080',
    storage: '19199',
    functions: '15001',
};

/** The credential-free demo project the emulators run as. */
export const PROJECT = 'demo-bookish';
export const BUCKET = `${PROJECT}.appspot.com`;
