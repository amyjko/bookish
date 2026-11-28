import { collaboratorsFrom, isEmail, isSubdomain, isUIDList } from './validate';

test('user ID lists are bounded lists of strings', () => {
    expect(isUIDList([])).toBe(true);
    expect(isUIDList(['a', 'b'])).toBe(true);
    expect(isUIDList(Array(101).fill('a'))).toBe(false);
    expect(isUIDList(['a', 1])).toBe(false);
    expect(isUIDList('a')).toBe(false);
    expect(isUIDList(undefined)).toBe(false);
});

test('emails must look like emails and be a sane length', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a b@c.co')).toBe(false);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail(`${'a'.repeat(320)}@b.co`)).toBe(false);
    expect(isEmail(42)).toBe(false);
});

test('subdomains are DNS labels', () => {
    expect(isSubdomain('my-book')).toBe(true);
    expect(isSubdomain('a')).toBe(true);
    expect(isSubdomain('-book')).toBe(false);
    expect(isSubdomain('book-')).toBe(false);
    expect(isSubdomain('a'.repeat(64))).toBe(false);
    expect(isSubdomain('my.book')).toBe(false);
    expect(isSubdomain('')).toBe(false);
    expect(isSubdomain(null)).toBe(false);
});

test('collaborators include every role on every shared book, and the user', () => {
    const people = collaboratorsFrom('me', [
        {
            book: { uids: ['owner'], readuids: ['stale-editor'] },
            editions: [
                { uids: ['edition-editor'], chapteruids: ['chapter-editor'] },
            ],
        },
        // Malformed data is ignored rather than crashing.
        { book: { uids: 'oops', readuids: [3] }, editions: [{}] },
    ]);
    expect([...people].sort()).toEqual(
        [
            'chapter-editor',
            'edition-editor',
            'me',
            'owner',
            'stale-editor',
        ].sort(),
    );
});
