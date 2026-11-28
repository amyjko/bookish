import { describe, test, expect, afterEach, vi } from 'vitest';
import {
    getSubdomain,
    pathWithoutSubdomain,
    getSubdomainURL,
} from './getSubdomain';

function at(url: string) {
    const location = new URL(url);
    vi.stubGlobal('window', { location });
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('getSubdomain', () => {
    test('finds a subdomain', () => {
        at('https://amy.bookish.press/');
        expect(getSubdomain()).toBe('amy');
        at('http://amy.localhost:5173/');
        expect(getSubdomain()).toBe('amy');
    });

    test('is undefined without one', () => {
        at('https://bookish.press/');
        expect(getSubdomain()).toBeUndefined();
        at('http://localhost:5173/');
        expect(getSubdomain()).toBeUndefined();
    });

    test('ignores IP addresses', () => {
        at('http://127.0.0.1:5173/');
        expect(getSubdomain()).toBeUndefined();
    });

    test('is undefined on the server', () => {
        vi.stubGlobal('window', undefined);
        expect(getSubdomain()).toBeUndefined();
    });
});

describe('pathWithoutSubdomain', () => {
    test('returns the path when there is no subdomain', () => {
        at('https://bookish.press/');
        expect(pathWithoutSubdomain('/write')).toBe('/write');
    });

    test('returns a full URL on the main domain', () => {
        at('https://amy.bookish.press/chapter?x=1');
        expect(pathWithoutSubdomain('/write')).toBe(
            'https://bookish.press/write?x=1',
        );
        at('http://amy.localhost:5173/');
        expect(pathWithoutSubdomain('/write')).toBe(
            'http://localhost:5173/write',
        );
    });
});

describe('getSubdomainURL', () => {
    test('builds a URL on the main domain', () => {
        at('https://bookish.press/');
        expect(getSubdomainURL('amy')).toBe('https://amy.bookish.press');
        at('https://other.bookish.press/');
        expect(getSubdomainURL('amy')).toBe('https://amy.bookish.press');
        at('http://localhost:5173/');
        expect(getSubdomainURL('amy')).toBe('http://amy.localhost:5173');
    });
});
