import { render } from '@testing-library/svelte';
import BookPreview from '#lib/components/BookPreview.svelte';
import Book, { type BookSpecification } from '#lib/models/book/Book.js';

const preview = (domain: string | undefined, write: boolean) => {
    const book = Book.fromJSON('bookid', {
        title: 'A Book',
        authors: [],
        description: '',
        cover: null,
        uids: [],
        readuids: [],
        editions: [],
        ...(domain ? { domain } : {}),
    } as unknown as BookSpecification);
    return render(BookPreview, { props: { book, write } })
        .getByText('Editions')
        .getAttribute('href');
};

// Readers have no editions page: /book/editions is a chapter that doesn't exist.
test('readers are sent to the editions on the contents page', () => {
    expect(preview('vanity', false)).toBe('/vanity#editions');
});

test('writers are sent to the editions page', () => {
    expect(preview('vanity', true)).toBe('/write/bookid/editions');
});
