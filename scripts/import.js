/**
 * Import a local book (a folder with book.json, chapters/, and images/) into
 * the latest edition of an existing book on bookish.press, in production.
 * This replaces that edition's chapters and images.
 *
 * usage: node scripts/import.js [path-to-book] [bookID]
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { styleText } from 'node:util';
import { readLocalEdition } from 'bookish-press/LocalBook';
import {
    PlatformEditionSchema,
    toPlatformEdition,
} from 'bookish-press/EditionSchema';

const log = console.log;

/** @param {unknown} err */
function exit(err) {
    console.log(`𐄂 ${styleText('red', String(err))}`);
    process.exit(1);
}

/** @param {string} message */
function error(message) {
    console.log(`𐄂 ${styleText('red', message)}`);
}

/** @param {string} message */
function success(message) {
    console.log(`✓ ${styleText('green', message)}`);
}

/**
 * Replace each @symbol not preceded by a backslash with its definition, since
 * the web app doesn't support symbols.
 * @param {string} text
 * @param {Record<string, string> | undefined} symbols
 */
export function substituteSymbols(text, symbols) {
    for (const [symbol, definition] of Object.entries(symbols ?? {}))
        text = text.replace(
            new RegExp('([^\\\\])@' + symbol + '\\b', 'g'),
            (_, before) => before + definition,
        );
    return text;
}

/**
 * Replace every mention of each local image name with its uploaded URL.
 * @param {string} text
 * @param {Map<string, string>} urls Image file names to URLs
 */
export function replaceImageNames(text, urls) {
    for (const [name, url] of urls) text = text.split(name).join(url);
    return text;
}

/**
 * Make a book.json into the edition bookish.press will store, with uploaded
 * image URLs in place of local names, and check it. Chapter references
 * (`ref`) and the book reference are added by the caller.
 * @param {import('bookish-press/EditionSchema').LocalEdition} local
 * @param {Map<string, string>} urls
 * @param {{ uids?: string[], gtagid?: string | null }} remote The edition being replaced
 */
export function toImportedEdition(local, urls, remote) {
    const edition = toPlatformEdition(local, remote);
    for (const [key, embed] of Object.entries(edition.images))
        if (typeof embed === 'string')
            edition.images[/** @type {keyof typeof edition.images} */ (key)] =
                replaceImageNames(embed, urls);
    for (const chapter of edition.chapters)
        if (chapter.image !== null)
            chapter.image = replaceImageNames(chapter.image, urls);
    return PlatformEditionSchema.parse(edition);
}

/**
 * Read and check the book at the given folder.
 * @param {string} bookPath
 */
export function getBook(bookPath) {
    if (!existsSync(bookPath))
        exit("Hm, the path you gave to your book doesn't seem to exist.");

    const { edition, chapters, errors } = readLocalEdition(
        path.join(bookPath, 'book.json'),
    );
    for (const problem of errors) error(problem);
    if (edition === undefined || errors.length > 0)
        exit("The book isn't ready to import. Fix the problems above.");
    // exit() doesn't return, but TypeScript can't tell.
    if (edition === undefined) throw new Error('unreachable');

    success('book.json is valid, and every chapter has text.');

    const texts = new Map(
        [...chapters].map(([id, text]) => [
            id,
            substituteSymbols(text, edition.symbols),
        ]),
    );

    const imagesPath = path.join(bookPath, 'images');
    const images = existsSync(imagesPath)
        ? readdirSync(imagesPath)
              .filter((file) => !file.startsWith('.'))
              .map((file) => path.join(imagesPath, file))
        : [];
    if (images.length === 0) log('No images/ folder, so no images to add.');

    return { edition, chapters: texts, images };
}

/**
 * Upload the book into the latest edition of the given book:
 * - Upload its images to Firebase storage and note their URLs
 * - Delete the edition's chapter documents
 * - Create a document for each chapter, with image names replaced by URLs
 * - Replace the edition with the local one, keeping its editors
 * @param {string} bookID
 * @param {import('bookish-press/EditionSchema').LocalEdition} localEdition
 * @param {Map<string, string>} chapters Chapter text by ID
 * @param {string[]} images Paths of image files
 */
async function upload(bookID, localEdition, chapters, images) {
    initializeApp({
        credential: cert(
            fileURLToPath(
                new URL(
                    '../bookish-prod-firebase-service-key.json',
                    import.meta.url,
                ),
            ),
        ),
        storageBucket: 'bookish-prod.appspot.com',
    });

    success('Initialized Firebase connection.');

    const db = getFirestore();
    const bucket = getStorage().bucket();

    const bookDoc = await db.collection('books').doc(bookID).get();
    if (!bookDoc.exists) exit(`Book with ID ${bookID} doesn't exist.`);
    const remoteBook = /** @type {{ editions: { ref: { id: string } }[] }} */ (
        bookDoc.data()
    );
    const editionID =
        remoteBook.editions[remoteBook.editions.length - 1].ref.id;
    const editionRef = db.collection(`books/${bookID}/editions`).doc(editionID);
    const editionDoc = await editionRef.get();
    if (!editionDoc.exists) exit(`Edition with ID ${editionID} doesn't exist.`);
    const remoteEdition = editionDoc.data() ?? {};

    success('Confirmed that the book exists.');

    /** @type {Map<string, string>} */
    const urls = new Map();
    for (const image of images) {
        const name = path.basename(image);
        const extension = path.extname(name).slice(1);
        const token = crypto.randomUUID();
        await bucket
            .file(`images/${bookID}/${name}`)
            .save(readFileSync(image), {
                metadata: {
                    contentType: `image/${extension}`,
                    metadata: { firebaseStorageDownloadTokens: token },
                },
            });
        urls.set(
            name,
            `https://firebasestorage.googleapis.com/v0/b/bookish-prod.appspot.com/o/images%2F${bookID}%2F${encodeURIComponent(name)}?alt=media&token=${token}`,
        );
        success(`Uploaded image ${urls.size}/${images.length} ${name}`);
    }

    // Check the edition before changing anything in the database.
    const edition = toImportedEdition(localEdition, urls, {
        uids: remoteEdition.uids,
        gtagid: remoteEdition.gtagid,
    });

    const chapterCollection = editionRef.collection('chapters');
    log("Deleting the edition's existing chapters.");
    await db.recursiveDelete(chapterCollection);
    success('Deleted chapters.');

    /** @type {Record<string, unknown>[]} */
    const chapterEntries = [];
    for (const chapter of edition.chapters) {
        const text = replaceImageNames(chapters.get(chapter.id) ?? '', urls);
        const ref = await chapterCollection.add({ text, uids: chapter.uids });
        chapterEntries.push({ ...chapter, ref });
    }
    success('Created every chapter.');

    await editionRef.set({
        ...edition,
        chapters: chapterEntries,
        bookRef: remoteEdition.bookRef ?? bookDoc.ref,
    });

    success('Updated the edition to refer to every chapter.');
}

async function main() {
    if (process.argv.length !== 4) {
        log('usage: node import.js [path-to-book] [bookID]');
        exit(
            "You can get your book's ID from the URL of table of contents page",
        );
    }
    const [, , bookPath, bookID] = process.argv;

    const { edition, chapters, images } = getBook(bookPath);
    const words = [...chapters.values()].reduce(
        (count, text) => count + text.split(' ').length,
        0,
    );
    success(
        `Okay, I found ${chapters.size} chapters spanning ${words} words and ${images.length} images.`,
    );

    await upload(bookID, edition, chapters, images);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
