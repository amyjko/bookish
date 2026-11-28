import { describe, test, expect } from 'vitest';
import BookMedia, { getUploadName } from './BookMedia';
import { makeBook } from '../../../tests/fixtures';

const media = new BookMedia(makeBook());

describe('getUploadName', () => {
    const id = 'uuid';
    test('keeps the extension', () => {
        expect(getUploadName('photo.jpg', id)).toBe('photo-uuid.jpg');
    });
    test('uses the last dot for the extension', () => {
        expect(getUploadName('my.photo.jpg', id)).toBe('my.photo-uuid.jpg');
    });
    test('omits the dot when there is no extension', () => {
        expect(getUploadName('photo', id)).toBe('photo-uuid');
    });
    test('treats a leading dot as part of the name', () => {
        expect(getUploadName('.hidden', id)).toBe('.hidden-uuid');
    });
    test('handles a trailing dot', () => {
        expect(getUploadName('photo.', id)).toBe('photo-uuid');
    });
});

describe('URLs', () => {
    test('makeThumbnailURL inserts the thumbnails folder after the book ID', () => {
        expect(
            media.makeThumbnailURL(
                'https://firebasestorage.googleapis.com/v0/b/p.appspot.com/o/images%2Ftestbook%2Fcat.png?alt=media',
            ),
        ).toBe(
            'https://firebasestorage.googleapis.com/v0/b/p.appspot.com/o/images%2Ftestbook%2Fthumbnails%2Fcat.png?alt=media',
        );
    });
    test('makeThumbnailURL leaves URLs without the book ID alone', () => {
        expect(media.makeThumbnailURL('https://example.com/cat.png')).toBe(
            'https://example.com/cat.png',
        );
    });
    test('makeThumbnailURL finds the book ID in the image path, not elsewhere', () => {
        expect(
            media.makeThumbnailURL(
                'https://host/v0/b/testbook.appspot.com/o/images%2Ftestbook%2Fcat.png?alt=media',
            ),
        ).toBe(
            'https://host/v0/b/testbook.appspot.com/o/images%2Ftestbook%2Fthumbnails%2Fcat.png?alt=media',
        );
    });
    test('stripTokenFromURL', () => {
        expect(media.stripTokenFromURL('https://x/a?alt=media&token=abc')).toBe(
            'https://x/a?alt=media',
        );
        expect(media.stripTokenFromURL('https://x/a?alt=media')).toBe(
            'https://x/a?alt=media',
        );
    });
    test('getImagePath', () => {
        expect(media.getImagePath()).toBe('images/testbook/');
    });
});
