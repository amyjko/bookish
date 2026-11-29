import { describe, test, expect } from 'vitest';
import {
    mineReference,
    splitIntoSentences,
    getUniqueReferenceID,
} from './mineReference';

describe('splitIntoSentences', () => {
    test('splits on periods', () => {
        expect(splitIntoSentences('One. Two. Three')).toEqual([
            'One',
            ' Two',
            ' Three',
        ]);
    });

    test('does not split after single initials', () => {
        expect(splitIntoSentences('Ko, A. J. Title here. Source')).toEqual([
            'Ko, A. J. Title here',
            ' Source',
        ]);
    });

    test('keeps digits and punctuation', () => {
        expect(splitIntoSentences('Vol 2, pp 3-4.')).toEqual(['Vol 2, pp 3-4']);
    });

    test('handles empty text', () => {
        expect(splitIntoSentences('')).toEqual([]);
    });
});

describe('getUniqueReferenceID', () => {
    test('combines author initials and the year', () => {
        expect(getUniqueReferenceID([], 'Ko, Myers, Smith', '2020')).toBe(
            'kms2020',
        );
        expect(getUniqueReferenceID([], 'Ko, A.; Myers, B.', '2020')).toBe(
            'km2020',
        );
    });

    test('appends letters to avoid collisions', () => {
        expect(getUniqueReferenceID(['k2020'], 'Ko', '2020')).toBe('k2020a');
        expect(getUniqueReferenceID(['k2020', 'k2020a'], 'Ko', '2020')).toBe(
            'k2020b',
        );
    });

    test('falls back to a random numeric ID that avoids collisions', () => {
        const id = getUniqueReferenceID([]);
        expect(id).toMatch(/^00[0-9]{4}$/);
        // With every ID but one taken, it has to find the free one.
        const taken = Array.from(
            { length: 10000 },
            (_, i) => '00' + i.toString().padStart(4, '0'),
        ).filter((id) => id !== '001234');
        expect(getUniqueReferenceID(taken, undefined, '2020')).toBe('001234');
    });
});

describe('mineReference', () => {
    test('extracts APA-style fields', () => {
        const ref = mineReference(
            [],
            'Ko, A. J., Myers, B. A. (2004). Designing the whyline: a debugging interface. ACM CHI. https://doi.org/10.1145/985692',
        );
        expect(ref.year).toBe('2004');
        expect(ref.url).toBe('https://doi.org/10.1145/985692');
        expect(ref.authors).toBe('Ko, A. J., Myers, B. A.');
        expect(ref.title).toBe('Designing the whyline: a debugging interface');
        expect(ref.source).toBe('ACM CHI');
        expect(ref.citationID).toBe('km2004');
    });

    test('keeps question marks on titles', () => {
        const ref = mineReference([], 'Ko, A. (2020). Why bother? Venue.');
        expect(ref.title).toBe('Why bother?');
    });

    test('handles text without a year or URL', () => {
        const ref = mineReference([], 'Somebody. Something');
        expect(ref.year).toBe('');
        expect(ref.url).toBe('');
        expect(ref.authors).toBe('Somebody');
        expect(ref.title).toBe('Something');
    });
});
