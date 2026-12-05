import type { ChapterIDKey } from './EditionSchema';
export type { ChapterIDKey, TOCHeaderKey } from './EditionSchema';

const ChapterIDs: Record<string, ChapterIDKey> = {
    TableOfContentsID: 'cover',
    ReferencesID: 'references',
    SearchID: 'search',
    MediaID: 'media',
    IndexID: 'index',
    GlossaryID: 'glossary',
    UnknownID: 'unknown',
};

export default ChapterIDs;
