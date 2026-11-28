/**
 * The reader's server-side load, against the Firestore emulator through
 * firebase-admin (which bypasses security rules, so this code alone decides
 * what the public sees): resolving books by subdomain and ID, editions by
 * number and ID, and never sending a draft's text or a book's permissions.
 */
import { load } from './+layout.server';
import {
    editionPathFor,
    resetFirestore,
    seedBook,
    unique,
} from '../../../tests/support/emulator';

type Loaded = {
    chapters: Promise<Record<string, string>>;
    meta: {
        bookID: string;
        editionID: string;
        book: Record<string, unknown>;
        edition: Record<string, unknown> | null;
    };
};

const run = (bookid: string, editionid?: string) =>
    load({ params: { bookid, editionid } } as Parameters<
        typeof load
    >[0]) as Promise<Loaded>;

const PUBLISHED = 1700000000000;
let publishedID: string;
let draftID: string;
let domain: string;

beforeAll(async () => {
    await resetFirestore();
    publishedID = `ssrpub${unique()}`;
    draftID = `ssrdraft${unique()}`;
    domain = `ssr-${unique()}`;
    await seedBook('owner-uid', publishedID, {
        title: 'Published Book',
        published: PUBLISHED,
        domain,
        editionEditors: ['editor-uid'],
        chapters: [
            { id: 'one', title: 'One', text: 'Public text.' },
            {
                id: 'two',
                title: 'Two',
                text: 'Also public.',
                uids: ['chapter-editor-uid'],
            },
        ],
    });
    await seedBook('owner-uid', draftID, {
        title: 'Draft Book',
        chapters: [{ id: 'one', title: 'One', text: 'Secret draft text.' }],
    });
});

test('resolves a published book by ID, with its chapter text', async () => {
    const loaded = await run(publishedID);
    expect(loaded.meta.bookID).toBe(publishedID);
    expect(loaded.meta.edition?.title).toBe('Published Book');
    expect(await loaded.chapters).toEqual({
        one: 'Public text.',
        two: 'Also public.',
    });
});

test('resolves a published book by subdomain', async () => {
    const loaded = await run(domain);
    expect(loaded.meta.bookID).toBe(publishedID);
    expect(loaded.meta.edition).not.toBeNull();
});

test('resolves an edition by number and by ID', async () => {
    expect((await run(publishedID, '1')).meta.edition?.number).toBe(1);
    const editionID = editionPathFor(publishedID).split('/').at(-1)!;
    expect((await run(publishedID, editionID)).meta.editionID).toBe(editionID);
});

test('a missing book or edition is a 404', async () => {
    await expect(run(`nosuchbook${unique()}`)).rejects.toMatchObject({
        status: 404,
    });
    await expect(run(publishedID, '7')).rejects.toMatchObject({
        status: 404,
    });
});

test('a draft shows as coming soon, without its text', async () => {
    const loaded = await run(draftID);
    expect(loaded.meta.book.title).toBe('Draft Book');
    expect(loaded.meta.edition).toBeNull();
    expect(await loaded.chapters).toEqual({});
});

test('a draft edition can’t be loaded by number or ID', async () => {
    await expect(run(draftID, '1')).rejects.toMatchObject({ status: 404 });
    const editionID = editionPathFor(draftID).split('/').at(-1)!;
    await expect(run(draftID, editionID)).rejects.toMatchObject({
        status: 404,
    });
});

test('who can edit a book is never sent to readers', async () => {
    for (const id of [publishedID, draftID]) {
        const { meta } = await run(id);
        const sent = JSON.stringify(meta);
        for (const uid of ['owner-uid', 'editor-uid', 'chapter-editor-uid'])
            expect(sent).not.toContain(uid);
    }
});
