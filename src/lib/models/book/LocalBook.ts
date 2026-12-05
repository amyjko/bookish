/**
 * Reading a book from disk: a book.json and a chapters/ folder of .bd files,
 * as bookish-reader binds and scripts/import.js imports (#377).
 *
 * This module uses node:fs and zod, so it's only for Node, and the package
 * entry must not import it. Use it as `bookish-press/LocalBook`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { LocalEditionSchema, type LocalEdition } from './EditionSchema.js';

export type LocalBook = {
    /** The validated book.json, or undefined if it couldn't be read or isn't valid. */
    edition: LocalEdition | undefined;
    /** The text of each chapter, by chapter ID. */
    chapters: Map<string, string>;
    /** Everything wrong with the book; it's ready to use only if this is empty. */
    errors: string[];
};

/**
 * Read and check the book whose book.json is at the given path. Its chapter
 * text is in chapters/<id>.bd next to it. Images are left to the caller.
 * Problems are returned, not thrown, so the caller decides how to report them.
 */
export function readLocalEdition(specPath: string): LocalBook {
    const chapters = new Map<string, string>();
    const errors: string[] = [];
    const fail = (error: string): LocalBook => ({
        edition: undefined,
        chapters,
        errors: [...errors, error],
    });

    if (!existsSync(specPath)) return fail(`There's no ${specPath}.`);

    let json: unknown;
    try {
        json = JSON.parse(readFileSync(specPath, 'utf8'));
    } catch (error) {
        return fail(
            `${specPath} isn't valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        );
    }

    const result = LocalEditionSchema.safeParse(json);
    if (!result.success)
        return {
            edition: undefined,
            chapters,
            errors: result.error.issues.map(
                (issue) =>
                    `${issue.path.length === 0 ? 'book.json' : issue.path.join('.')}: ${issue.message}`,
            ),
        };
    // The schema has no defaults or transforms, so a valid book.json is its own
    // parse result; keep it as written, in its author's key order, so bound
    // books don't change just because they were validated.
    const edition = json as LocalEdition;

    const chaptersPath = path.join(path.dirname(specPath), 'chapters');
    if (!existsSync(chaptersPath))
        return fail(`There's no chapters/ folder next to ${specPath}.`);

    const ids = new Set(edition.chapters.map((chapter) => chapter.id));
    for (const file of readdirSync(chaptersPath).sort()) {
        if (!file.endsWith('.bd')) continue;
        const id = file.slice(0, -'.bd'.length);
        if (ids.has(id))
            chapters.set(
                id,
                readFileSync(path.join(chaptersPath, file), 'utf8'),
            );
        else
            errors.push(
                `chapters/${file} doesn't match any chapter ID in book.json.`,
            );
    }

    for (const id of ids)
        if (!chapters.has(id))
            errors.push(
                `Chapter "${id}" has no text. Is there a chapters/${id}.bd?`,
            );

    return { edition, chapters, errors };
}
