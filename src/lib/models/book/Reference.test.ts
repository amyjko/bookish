import { describe, test, expect } from 'vitest';
import Reference from './Reference';

const ref = new Reference(
    'Ko2020',
    'Ko, A.',
    '2020',
    'Title',
    'Source',
    'https://x',
    'Summary',
);

describe('Reference', () => {
    test('lowercases citation IDs', () => {
        expect(ref.citationID).toBe('ko2020');
        expect(ref.withCitationID('ABC').citationID).toBe('abc');
    });

    test('toList is the stored order', () => {
        expect(ref.toList()).toEqual([
            'Ko, A.',
            '2020',
            'Title',
            'Source',
            'https://x',
            'Summary',
        ]);
        expect(new Reference('x').toList()).toEqual(['', '', '', '', '', '']);
    });

    test('toText separates every field with a space', () => {
        expect(ref.toText()).toBe('Ko, A. 2020 Title Source Summary');
        expect(new Reference('x', 'A', '2000', 'T', 'S').toText()).toBe(
            'A 2000 T S',
        );
        expect(new Reference('x', 'A', '', 'T').toText()).toBe('A T');
    });

    test('equals compares content, including the URL', () => {
        expect(ref.equals(ref.copy())).toBe(true);
        expect(ref.equals(ref.withCitationID('other'))).toBe(true);
        expect(ref.equals(ref.withAuthors('B'))).toBe(false);
        expect(ref.equals(ref.withYear('2021'))).toBe(false);
        expect(ref.equals(ref.withTitle('T2'))).toBe(false);
        expect(ref.equals(ref.withSource('S2'))).toBe(false);
        expect(ref.equals(ref.withSummary('S2'))).toBe(false);
        expect(ref.equals(ref.withURL('https://y'))).toBe(false);
    });

    test('with* methods do not mutate', () => {
        ref.withTitle('Other');
        expect(ref.title).toBe('Title');
        expect(ref.withURL('u').url).toBe('u');
    });
});
