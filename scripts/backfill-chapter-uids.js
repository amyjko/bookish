/**
 * Copies each chapter's editors onto its chapter document (#372).
 *
 * The Firestore rules guard chapter text with the `uids` on each chapter
 * document, because rules can't look a chapter up in its edition's `chapters`
 * list. The app writes those `uids` whenever it creates a chapter or changes
 * its editors; this backfills chapter documents written before it did. Run it
 * before deploying the rules that rely on them, or chapter editors will be
 * locked out of chapters whose documents lack `uids`.
 *
 * It is idempotent: it only writes documents whose `uids` differ from the
 * edition's, and it merges, so chapter text is never touched.
 *
 * usage: node scripts/backfill-chapter-uids.js <dev|prod|emulator> [--dry-run]
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { pathToFileURL } from 'node:url';

/**
 * Whether two lists hold the same strings, in any order.
 * @param {string[]} a
 * @param {string[]} b
 */
function sameMembers(a, b) {
    const set = new Set(a);
    return a.length === b.length && b.every((x) => set.has(x));
}

/**
 * Backfill every chapter document in the given Firestore database. Returns
 * counts, and the chapter documents that couldn't be backfilled because their
 * edition entry has no ref or the document doesn't exist.
 * @param {import('firebase-admin/firestore').Firestore} db
 * @param {{ dryRun?: boolean, log?: (line: string) => void }} [options]
 */
export async function backfillChapterUIDs(
    db,
    { dryRun = false, log = () => {} } = {},
) {
    const counts = { editions: 0, chapters: 0, written: 0, unchanged: 0 };
    /** @type {string[]} */
    const problems = [];

    const books = await db.collection('books').listDocuments();
    for (const book of books) {
        const editions = await book.collection('editions').get();
        for (const edition of editions.docs) {
            counts.editions++;
            const chapters = edition.get('chapters') ?? [];
            for (const chapter of chapters) {
                counts.chapters++;
                const where = `${edition.ref.path} chapter "${chapter.id}"`;
                if (!chapter.ref) {
                    problems.push(`${where} has no document reference`);
                    continue;
                }
                const document = await chapter.ref.get();
                if (!document.exists) {
                    problems.push(
                        `${where}: ${chapter.ref.path} doesn't exist`,
                    );
                    continue;
                }
                const uids = chapter.uids ?? [];
                const current = document.get('uids');
                if (Array.isArray(current) && sameMembers(current, uids)) {
                    counts.unchanged++;
                    continue;
                }
                log(
                    `${dryRun ? 'Would set' : 'Setting'} ${chapter.ref.path} uids to [${uids.join(', ')}]`,
                );
                if (!dryRun) await chapter.ref.set({ uids }, { merge: true });
                counts.written++;
            }
        }
    }
    return { ...counts, problems };
}

/** @type {Record<string, { projectId: string, key?: string }>} */
const PROJECTS = {
    dev: {
        projectId: 'bookish-dev-21ac3',
        key: 'bookish-dev-firebase-service-key.json',
    },
    prod: {
        projectId: 'bookish-prod',
        key: 'bookish-prod-firebase-service-key.json',
    },
    emulator: { projectId: 'demo-bookish' },
};

async function main() {
    const [target, ...flags] = process.argv.slice(2);
    const project = PROJECTS[target];
    if (project === undefined || flags.some((f) => f !== '--dry-run')) {
        console.log(
            'usage: node scripts/backfill-chapter-uids.js <dev|prod|emulator> [--dry-run]',
        );
        process.exit(1);
    }
    if (target === 'emulator' && !process.env.FIRESTORE_EMULATOR_HOST) {
        console.log('Set FIRESTORE_EMULATOR_HOST to backfill an emulator.');
        process.exit(1);
    }
    if (target !== 'emulator' && process.env.FIRESTORE_EMULATOR_HOST) {
        console.log(
            `FIRESTORE_EMULATOR_HOST is set; unset it to backfill ${target}.`,
        );
        process.exit(1);
    }
    const dryRun = flags.includes('--dry-run');

    const app = initializeApp({
        projectId: project.projectId,
        ...(project.key ? { credential: cert(project.key) } : {}),
    });
    const result = await backfillChapterUIDs(getFirestore(app), {
        dryRun,
        log: (line) => console.log(line),
    });

    console.log(
        `${project.projectId}: ${result.editions} editions, ${result.chapters} chapters; ` +
            `${result.written} ${dryRun ? 'to write' : 'written'}, ${result.unchanged} already right.`,
    );
    for (const problem of result.problems) console.log(`! ${problem}`);
    process.exit(result.problems.length > 0 ? 2 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
