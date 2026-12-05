// The #372 backfill: copies each chapter's editors from its edition onto its
// chapter document, which the Firestore rules now read.
import { afterAll, beforeAll, expect, test } from 'vitest';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { backfillChapterUIDs } from '../../scripts/backfill-chapter-uids.js';
import { PROJECT } from './support/ports';
import {
    editionPathFor,
    putDoc,
    readDoc,
    resetFirestore,
    S,
    seedBook,
} from './support/emulator';

let app: App;
let db: Firestore;

beforeAll(async () => {
    await resetFirestore();
    app = initializeApp({ projectId: PROJECT }, 'backfill');
    db = getFirestore(app);
});

afterAll(async () => {
    await deleteApp(app);
});

test('copies chapter editors onto chapter documents that lack them', async () => {
    await seedBook('owner', 'backfilled', {
        chapters: [
            { id: 'one', title: 'One', text: 'First.', uids: ['owner', 'ed'] },
            { id: 'two', title: 'Two', text: 'Second.' },
        ],
    });
    const chapters = `${editionPathFor('backfilled')}/chapters`;
    // Chapter documents as the app wrote them before #372: text only.
    await putDoc(`${chapters}/one`, { text: S('First.') });
    await putDoc(`${chapters}/two`, { text: S('Second.') });

    const dry = await backfillChapterUIDs(db, { dryRun: true });
    expect(dry).toMatchObject({ chapters: 2, written: 2, problems: [] });
    expect(await readDoc(`${chapters}/one`)).toEqual({ text: 'First.' });

    const run = await backfillChapterUIDs(db);
    expect(run).toMatchObject({ written: 2, unchanged: 0, problems: [] });
    expect(await readDoc(`${chapters}/one`)).toEqual({
        text: 'First.',
        uids: ['owner', 'ed'],
    });
    expect(await readDoc(`${chapters}/two`)).toEqual({
        text: 'Second.',
        uids: ['owner'],
    });

    // Running it again changes nothing.
    const again = await backfillChapterUIDs(db);
    expect(again).toMatchObject({ written: 0, unchanged: 2 });
});

test('reports chapters whose documents are missing', async () => {
    await resetFirestore();
    await seedBook('owner', 'orphaned', {
        chapters: [{ id: 'gone', title: 'Gone', text: 'x' }],
    });
    await db.doc(`${editionPathFor('orphaned')}/chapters/gone`).delete();
    const result = await backfillChapterUIDs(db);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain("doesn't exist");
});
