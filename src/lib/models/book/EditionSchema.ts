/**
 * The one description of an edition's data, for both kinds of book (#378):
 *
 * - LocalEdition: a book.json on disk, which bookish-reader binds and
 *   scripts/import.js imports. Many fields are optional.
 * - PlatformEdition: an edition as bookish.press stores it, which adds who may
 *   edit it and fills in every field.
 *
 * The TypeScript types of editions, chapters, and themes are inferred from
 * these schemas, so they can't drift apart, and Schema.ts derives the JSON
 * Schema that bookish-press/Schema exports from LocalEdition.
 *
 * This module loads zod, so the package entry (and so every bound book) must
 * not import it at runtime; import its types with `import type`.
 */
import * as z from 'zod';

/** An embed: |url|description|caption|credit|. */
const Embed = z
    .string()
    .regex(
        /^\|.+\|.+\|.+\|.+\|$/,
        'must be an embed: |url|description|caption|credit|',
    )
    .nullable();

const ChapterIDKeys = [
    'references',
    'search',
    'media',
    'index',
    'glossary',
    'unknown',
    'cover',
] as const;
const TOCHeaderKeys = [
    'chapters',
    'acknowledgements',
    'license',
    'print',
    'epub',
    'citation',
] as const;

/* Themes (#310) */

export const ThemeColorsSchema = z.strictObject({
    backgroundColor: z.string(),
    blockBackgroundColor: z.string(),
    errorBackgroundColor: z.string(),
    borderColorLight: z.string(),
    borderColorBold: z.string(),
    paragraphColor: z.string(),
    mutedColor: z.string(),
    highlightColor: z.string(),
    commentColor: z.string(),
    errorColor: z.string(),
    linkColor: z.string(),
    bulletColor: z.string(),
});

/** An optional group of optional string settings. */
const settings = <const Key extends string>(keys: readonly Key[]) =>
    z
        .strictObject(
            Object.fromEntries(keys.map((k) => [k, z.string().optional()])) as {
                [K in Key]: z.ZodOptional<z.ZodString>;
            },
        )
        .optional();

export const ThemeSchema = z.strictObject({
    /** URLs of CSS files, such as @font-face declarations or other custom style. */
    imports: z.array(z.string()).optional(),
    light: ThemeColorsSchema.optional(),
    dark: ThemeColorsSchema.optional(),
    fonts: settings([
        'paragraphFontFamily',
        'headerFontFamily',
        'codeFontFamily',
        'bulletFontFamily',
    ]),
    sizes: settings([
        'paragraphFontSize',
        'blockFontSize',
        'smallFontSize',
        'titleFontSize',
        'header1FontSize',
        'header2FontSize',
        'header3FontSize',
        'codeFontSize',
    ]),
    weights: settings([
        'headerFontWeight',
        'paragraphFontWeight',
        'boldFontWeight',
        'linkFontWeight',
        'codeFontWeight',
        'bulletFontWeight',
    ]),
    spacing: settings([
        'paragraphLineHeight',
        'paragraphLineHeightTight',
        'headerLineHeight',
        'paragraphSpacing',
        'headerSpacing',
        'indent',
        'inlinePadding',
        'blockPadding',
        'roundedness',
    ]),
});

/* References, glossary */

/**
 * A reference: either text, or [authors, year, title, source, url or null,
 * then any summary text].
 */
export const ReferenceSchema = z.union([
    z.string(),
    z.tuple(
        [
            z.string(),
            z.union([z.int(), z.string()]),
            z.string(),
            z.string(),
            // The app stores a missing URL as ''.
            z.union([z.url(), z.literal('')]).nullable(),
        ],
        z.string(),
    ),
]);

export const DefinitionSchema = z.strictObject({
    phrase: z.string(),
    definition: z.string(),
    synonyms: z.array(z.string()).optional(),
});

/* Chapters */

/**
 * A chapter as book.json describes it. Like the schema before it, other keys
 * are allowed, and kept (bound books' example data carries platform fields).
 */
export const LocalChapterSchema = z.looseObject({
    id: z.string().regex(/^[a-zA-Z0-9]+$/, 'must be letters and digits only'),
    title: z.string(),
    image: Embed,
    authors: z.array(z.string()).optional(),
    /** True by default. */
    numbered: z.boolean().optional(),
    forthcoming: z.boolean().optional(),
    section: z.string().optional(),
});

/** A chapter as bookish.press stores it in its edition. */
export const PlatformChapterSchema = z.strictObject({
    ...LocalChapterSchema.shape,
    authors: z.array(z.string()),
    numbered: z.boolean(),
    forthcoming: z.boolean(),
    /** Who may edit this chapter. */
    uids: z.array(z.string()),
    /**
     * A string means that we know the chapter's text; null means we haven't
     * loaded it yet from the database and should not be editing or saving it.
     * Chapter text is stored in its own document, not the edition.
     */
    text: z.string().nullable().optional(),
});

/* Editions */

const editionFields = {
    title: z.string(),
    /** Sorted numerically. */
    number: z.number(),
    /** A summary of the revisions in the edition. */
    summary: z.string(),
    /** When the edition was published, or null if it hasn't been. */
    published: z.number().nullable(),
    authors: z.array(z.string()),
    description: z.string(),
    license: z.string(),
    acknowledgements: z.string(),
    sources: z.record(z.string(), z.string()),
    references: z.record(z.string(), ReferenceSchema),
};

/** A book.json, as bound by bookish-reader and imported by scripts/import.js. */
export const LocalEditionSchema = z.strictObject({
    ...editionFields,
    /** Custom images for built-in chapters. */
    images: z.partialRecord(z.enum(ChapterIDKeys), Embed),
    /** Custom names for built-in chapters and table of contents headers. */
    headers: z
        .partialRecord(z.enum([...ChapterIDKeys, ...TOCHeaderKeys]), z.string())
        .optional(),
    chapters: z.array(LocalChapterSchema),
    tags: z.array(z.string()).optional(),
    symbols: z.record(z.string(), z.string()).optional(),
    glossary: z.record(z.string(), DefinitionSchema).optional(),
    theme: ThemeSchema.nullable().optional(),
    base: z.string().nullable().optional(),
    /** An optional Google Analytics tag ID. */
    gtagid: z.string().nullable().optional(),
});

/**
 * An edition as bookish.press stores it, less its reference to its book
 * (bookRef), which isn't JSON; see EditionSpecification.
 */
export const PlatformEditionSchema = z.strictObject({
    ...LocalEditionSchema.shape,
    images: z.partialRecord(z.enum(ChapterIDKeys), Embed),
    chapters: z.array(PlatformChapterSchema),
    tags: z.array(z.string()),
    symbols: z.record(z.string(), z.string()),
    glossary: z.record(z.string(), DefinitionSchema),
    theme: ThemeSchema.nullable(),
    base: z.string().nullable(),
    gtagid: z.string().nullable(),
    /** People who may edit this edition. */
    uids: z.array(z.string()),
    /** Everyone who may edit at least one chapter; the Firestore rules use it. */
    chapteruids: z.array(z.string()),
    /** Leases: who is editing which content, by content ID. */
    active: z.record(z.string(), z.string()),
});

export type ThemeColors = z.infer<typeof ThemeColorsSchema>;
export type Theme = z.infer<typeof ThemeSchema>;
export type Reference = z.infer<typeof ReferenceSchema>;
export type Definition = z.infer<typeof DefinitionSchema>;
export type LocalChapter = z.infer<typeof LocalChapterSchema>;
export type LocalEdition = z.infer<typeof LocalEditionSchema>;
export type PlatformChapter = z.infer<typeof PlatformChapterSchema>;
export type PlatformEdition = z.infer<typeof PlatformEditionSchema>;
export type ChapterIDKey = (typeof ChapterIDKeys)[number];
export type TOCHeaderKey = (typeof TOCHeaderKeys)[number];

/**
 * Make a book.json into an edition as bookish.press stores it, filling in the
 * fields a local book doesn't have, with the same defaults Chapter.fromJSON
 * and Edition.fromJSON use. Imported chapters start with no chapter editors,
 * so nor does the edition. The caller adds the Firestore references
 * (bookRef, and each chapter's ref).
 */
export function toPlatformEdition(
    local: LocalEdition,
    remote?: { uids?: string[]; gtagid?: string | null },
): PlatformEdition {
    return {
        ...local,
        tags: local.tags ?? [],
        symbols: local.symbols ?? {},
        glossary: local.glossary ?? {},
        theme: local.theme ?? null,
        base: local.base ?? null,
        gtagid: local.gtagid ?? remote?.gtagid ?? null,
        uids: remote?.uids ?? [],
        chapteruids: [],
        active: {},
        chapters: local.chapters.map((chapter) => ({
            id: chapter.id,
            title: chapter.title,
            image: chapter.image,
            authors: chapter.authors ?? [],
            numbered: chapter.numbered ?? true,
            forthcoming: chapter.forthcoming ?? false,
            ...(chapter.section === undefined
                ? {}
                : { section: chapter.section }),
            uids: [],
        })),
    };
}
