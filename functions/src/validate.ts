/**
 * Pure input checks and access logic for the callable functions, kept apart
 * from the Firebase runtime so they can be unit tested
 * (functions/src/validate.test.ts, run by the root `npm run test:ci`).
 */

/** At most 100 user IDs, all strings. */
export function isUIDList(uids: unknown): uids is string[] {
    return (
        Array.isArray(uids) &&
        uids.length <= 100 &&
        uids.every((uid) => typeof uid === 'string')
    );
}

/** A plausible email address of a sane length. */
export function isEmail(email: unknown): email is string {
    return (
        typeof email === 'string' &&
        email.length <= 320 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    );
}

/** A valid subdomain label: 1-63 letters, digits, and inner hyphens. */
export function isSubdomain(domain: unknown): domain is string {
    return (
        typeof domain === 'string' &&
        /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(domain)
    );
}

type Roles = { uids?: unknown; readuids?: unknown };
type EditionRoles = { uids?: unknown; chapteruids?: unknown };

/**
 * Everyone who shares any of the given books with a user, including the user:
 * book editors (uids), the book's copy of its edition and chapter editors
 * (readuids), and each edition's own editors, which are the source of truth.
 */
export function collaboratorsFrom(
    uid: string,
    books: { book: Roles; editions: EditionRoles[] }[],
): Set<string> {
    const collaborators = new Set<string>([uid]);
    const add = (ids: unknown) => {
        if (Array.isArray(ids))
            for (const id of ids)
                if (typeof id === 'string') collaborators.add(id);
    };
    for (const { book, editions } of books) {
        add(book.uids);
        add(book.readuids);
        for (const edition of editions) {
            add(edition.uids);
            add(edition.chapteruids);
        }
    }
    return collaborators;
}
