// Setup for the vitest emulator project (src/**/*.emu.test.ts).
//
// The app's Firebase.ts connects to the emulators when PUBLIC_CONTEXT is
// 'local', on the ports in SvelteKit's dynamic public env, which Kit reads
// from process.env when vitest loads the config — so `npm run test:emu` sets
// PUBLIC_EMULATOR_* and PUBLIC_FIREBASE_PROJECT_ID. firebase-admin (the
// reader's server load) finds the emulators through *_EMULATOR_HOST instead.
//
// If any of that is missing, the app would silently fall back to the
// standard emulator ports, which other projects on this machine use, so
// refuse to run rather than touch someone else's emulators.
import { EMULATOR_PORTS, PROJECT } from './support/ports';
import { emulatorsRunning } from './support/emulator';
import { PUBLIC_CONTEXT } from '$app/env/public';
import { app, auth } from '../lib/models/Firebase';

process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${EMULATOR_PORTS.firestore}`;
process.env.FIREBASE_AUTH_EMULATOR_HOST = `127.0.0.1:${EMULATOR_PORTS.auth}`;
process.env.FIREBASE_STORAGE_EMULATOR_HOST = `127.0.0.1:${EMULATOR_PORTS.storage}`;

const authPort = (auth as unknown as { emulatorConfig?: { port: number } })
    ?.emulatorConfig?.port;
if (
    PUBLIC_CONTEXT !== 'local' ||
    app?.options.projectId !== PROJECT ||
    String(authPort) !== EMULATOR_PORTS.auth
)
    throw new Error(
        `The app's Firebase isn't pointed at the test emulators (context ${PUBLIC_CONTEXT}, project ${app?.options.projectId}, auth port ${authPort}). Use \`npm run test:emu\`.`,
    );

if (!(await emulatorsRunning()))
    throw new Error(
        'The test emulators are not running. Use `npm run test:emu`, which starts them.',
    );
