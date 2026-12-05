import { expect, test } from 'vitest';
import * as Themes from '#lib/models/book/Theme.js';
import type ThemeColors from '#lib/models/book/ThemeColors.js';

/**
 * The default themes must keep text readable in light and dark mode (#375,
 * #406): WCAG AA asks for a
 * contrast ratio of at least 4.5:1 for body-size text. Each of these colors is
 * used as text on the page background and inside blocks (captions, code,
 * lists, links in callouts), so check both backgrounds.
 *
 * highlightColor is deliberately absent: it's also the background behind
 * highlighted text, so it can't simply be made lighter in dark mode.
 */
const TEXT_COLORS: (keyof ThemeColors)[] = [
    'paragraphColor',
    'mutedColor',
    'linkColor',
    'commentColor',
    'bulletColor',
];
const BACKGROUNDS: (keyof ThemeColors)[] = [
    'backgroundColor',
    'blockBackgroundColor',
];

/** WCAG 2 relative luminance of a #RRGGBB color. */
function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

test('contrast matches WCAG’s published examples', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
});

const modes = Object.entries(Themes).flatMap(([name, theme]) => {
    const { light, dark } = theme as {
        light?: ThemeColors;
        dark?: ThemeColors;
    };
    return [
        ...(light ? [[`${name} light`, light] as const] : []),
        ...(dark ? [[`${name} dark`, dark] as const] : []),
    ];
});

test('every default theme has light and dark modes to check', () => {
    expect(modes.length).toBeGreaterThanOrEqual(12);
});

test.each(modes)('%s text meets WCAG AA', (_, colors) => {
    const failures = TEXT_COLORS.flatMap((fg) =>
        BACKGROUNDS.flatMap((bg) => {
            const ratio = contrast(colors[fg], colors[bg]);
            return ratio < 4.5
                ? [
                      `${fg} ${colors[fg]} on ${bg} ${colors[bg]}: ${ratio.toFixed(2)}`,
                  ]
                : [];
        }),
    );
    expect(failures).toEqual([]);
    expect(
        contrast(colors.errorColor, colors.errorBackgroundColor),
    ).toBeGreaterThanOrEqual(4.5);
});
