<script lang="ts">
    import Footer from './Footer.svelte';
    import Header from './Header.svelte';
    import Auth from '#lib/components/Auth.svelte';
    import { writable, type Writable } from 'svelte/store';
    import { onMount, setContext, untrack } from 'svelte';
    import {
        CARET,
        BOOK,
        EDITION,
        STATUS,
        type EditionStore,
        type StatusStore,
        type ChapterText,
        CHAPTERTEXT,
        type EditorsStore,
        EDITORS,
        UNSAVED,
        type UnsavedStore,
    } from '#lib/components/page/Contexts.js';
    import UnsavedNotice from '#lib/components/page/UnsavedNotice.svelte';
    import type Book from '#lib/models/book/Book.js';
    import type Edition from '#lib/models/book/Edition.js';
    import type CaretState from '#lib/components/editor/CaretState.js';
    import BookSaveStatus from '#lib/models/book/BookSaveStatus.js';
    import {
        getUserEmails,
        updateBook,
        updateEdition,
    } from '#lib/models/CRUD.js';
    import { page } from '$app/state';
    import { auth } from '#lib/models/Firebase.js';
    import Analytics from '#lib/components/page/Analytics.svelte';
    interface Props {
        children?: import('svelte').Snippet;
    }

    let { children }: Props = $props();

    // A global store context for the focused editor, used to display toolbar.
    let caret = writable<CaretState | undefined>(undefined);
    setContext(CARET, caret);

    // A global store for the current book. It's at the root so the header can do breadcrumbs.
    let book = writable<Book | undefined>(undefined);
    setContext<Writable<Book | undefined>>(BOOK, book);

    // A global store for the current edition. It's at the root so the header can do breadcrumbs.
    let edition = writable<Edition | undefined>(undefined);
    setContext<EditionStore>(EDITION, edition);

    // A global store for the current chapter text. It's at the root so the header can do breadcrumbs.
    let chapterText = writable<ChapterText | undefined>(undefined);
    setContext<Writable<ChapterText | undefined>>(CHAPTERTEXT, chapterText);

    // A global store for save feedback.
    let status = writable<BookSaveStatus>(BookSaveStatus.Saved);
    setContext<StatusStore>(STATUS, status);

    // Text whose save was refused, kept for the author to copy.
    let unsaved: UnsavedStore = writable(undefined);
    setContext<UnsavedStore>(UNSAVED, unsaved);

    // While saves are failing, the edits exist only in this page: ask before
    // it closes.
    // Set when the author chooses to discard what couldn't be saved, so the
    // reload that follows doesn't ask them to confirm it again.
    let discarding = false;
    function discardAndReload() {
        discarding = true;
        location.reload();
    }
    $effect(() => {
        if ($status !== BookSaveStatus.Error) return;
        const warn = (event: BeforeUnloadEvent) => {
            if (discarding) return;
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    });

    // A global store mapping user IDs to emails, a more human readable form of identity.
    let editors = writable<Map<string, string>>(new Map());
    setContext<EditorsStore>(EDITORS, editors);

    async function retrieveEmails(uids: string[]) {
        if (uids.length === 0) return;
        // Mark all of the emails as being retrieved so that we don't redundantly retrieve them.
        for (const uid of uids) $editors.set(uid, '');
        const emails = await getUserEmails(uids).catch(() => null);
        // Couldn't look them up (signed out, or offline): forget the
        // placeholders so the next change tries again.
        if (emails === null) {
            for (const uid of uids) $editors.delete(uid);
            return;
        }
        for (const [uid, email] of emails.entries()) $editors.set(uid, email);
        editors.set(new Map($editors));
    }

    // These are internal bookkeeping, not UI state: they must NOT be $state,
    // because the effects below both read and write them, which would make
    // each effect invalidate itself forever.
    let bookTimer: NodeJS.Timeout | undefined = undefined;
    let editionTimer: NodeJS.Timeout | undefined = undefined;
    function debounce(timer: NodeJS.Timeout | undefined, fun: Function) {
        clearTimeout(timer);
        return setTimeout(() => {
            fun();
        }, 1000);
    }

    /** The edition as last stored in Firestore: what the next save diffs
     *  against. Internal bookkeeping, not $state. It only advances when a
     *  save succeeds, so a failed save's changes are carried by the next. */
    let previousSavedEdition: Edition | undefined = undefined;
    /** Whether an edition save is in flight, and whether another was asked
     *  for meanwhile; saves never overlap, since each diffs against the last. */
    let savingEdition = false;
    let editionSaveRequested = false;
    /** Failed saves retry with backoff, capped, until one succeeds. */
    let editionRetry: NodeJS.Timeout | undefined = undefined;
    let bookRetry: NodeJS.Timeout | undefined = undefined;
    let editionFailures = 0;
    let bookFailures = 0;
    /** The book and edition save separately; show the worse of the two, so
     *  one succeeding never hides the other failing. */
    const saveStates = {
        book: BookSaveStatus.Saved,
        edition: BookSaveStatus.Saved,
    };
    const severity = [
        BookSaveStatus.Saved,
        BookSaveStatus.Changed,
        BookSaveStatus.Saving,
        BookSaveStatus.Error,
    ];
    function setStatus(which: 'book' | 'edition', value: BookSaveStatus) {
        saveStates[which] = value;
        status.set(
            severity.indexOf(saveStates.book) >
                severity.indexOf(saveStates.edition)
                ? saveStates.book
                : saveStates.edition,
        );
    }
    const backoff = (failures: number) =>
        Math.min(30000, 1000 * 2 ** Math.min(failures, 5));

    /** Failures that retrying can't fix, such as access being revoked. */
    const PERMANENT = [
        'permission-denied',
        'unauthenticated',
        'invalid-argument',
        'failed-precondition',
        'not-found',
    ];
    const isPermanent = (error: unknown) =>
        PERMANENT.includes(String((error as { code?: unknown })?.code ?? ''));

    /**
     * Editions whose saves were refused outright, so they aren't sent again.
     * Firestore rolls back a refused write, which arrives as a snapshot; without
     * this, each rollback would trigger another refused save, forever.
     */
    const refused = new Set<string>();
    function fingerprint(edition: Edition) {
        return JSON.stringify(
            [edition.toObject(), edition.chapters.map((c) => c.text)],
            (_, value) =>
                value !== null &&
                typeof value === 'object' &&
                'path' in value &&
                'id' in value
                    ? value.path
                    : value,
        );
    }

    /**
     * Whether the signed-in person has any role on this book that lets them
     * save it. Readers of a book they can't edit change nothing, and their
     * saves would only be refused, so they never attempt one. (If who's signed
     * in isn't known yet, let the rules decide.)
     */
    function maySave(edition: Edition | undefined) {
        const uid = auth?.currentUser?.uid;
        if (uid === undefined || $book === undefined) return true;
        return (
            $book.uids.includes(uid) ||
            $book.editions.some(
                (info) =>
                    info.editionuids.includes(uid) ||
                    info.chapteruids.includes(uid),
            ) ||
            (edition !== undefined &&
                (edition.uids.includes(uid) ||
                    edition.getChapterUIDS().includes(uid)))
        );
    }

    async function saveEdition() {
        if ($edition === undefined) return;
        if (!maySave($edition)) {
            previousSavedEdition = $edition;
            setStatus('edition', BookSaveStatus.Saved);
            return;
        }
        if (savingEdition) {
            editionSaveRequested = true;
            return;
        }
        clearTimeout(editionRetry);

        // Save the edition as it is now; edits made while this save is in
        // flight are saved by the next.
        const saving = $edition;

        // Don't resend an edition whose save was already refused.
        if (refused.size > 0 && refused.has(fingerprint(saving))) {
            setStatus('edition', BookSaveStatus.Error);
            return;
        }
        const previousDocID = previousSavedEdition?.getEditionRef()?.id;
        const newDocID = saving.getEditionRef()?.id;

        // If there's a book, and there's an edition but no previous doc, or we're updating the same doc,
        // update the edition.
        if (
            $book &&
            (previousDocID === undefined ||
                (newDocID !== undefined &&
                    previousDocID !== undefined &&
                    newDocID === previousDocID))
        ) {
            savingEdition = true;
            setStatus('edition', BookSaveStatus.Saving);
            try {
                // Get the chapter refs from the updated edition
                const newChapterRefs = await updateEdition(
                    $book,
                    previousSavedEdition,
                    saving,
                );

                // New chapters now have documents; record their refs.
                const withRefs = (revised: Edition) => {
                    for (const [id, ref] of newChapterRefs) {
                        const chap = revised.chapters.find(
                            (chapter) => chapter.id === id,
                        );
                        if (chap && chap.ref === undefined)
                            revised = revised.withRevisedChapter(
                                chap,
                                chap.withRef(ref),
                            );
                    }
                    return revised;
                };
                const saved = withRefs(saving);
                previousSavedEdition = saved;
                editionFailures = 0;
                refused.clear();
                unsaved.set(undefined);

                // Set the edition after we save it, since things like chapter refs can change for new chapters.
                const current = $edition;
                const edited = current !== saving;
                const revised = edited ? withRefs(current) : saved;
                if (revised !== current) edition.set(revised);

                setStatus(
                    'edition',
                    edited || editionSaveRequested
                        ? BookSaveStatus.Changed
                        : BookSaveStatus.Saved,
                );
            } catch (error) {
                console.error(error);
                setStatus('edition', BookSaveStatus.Error);
                // Retry failures that might pass, like a dropped connection;
                // remember refusals, which won't, so they aren't resent.
                if (isPermanent(error)) {
                    refused.add(fingerprint(saving));
                    // Keep what couldn't be saved, so the author can copy it.
                    // Only edits made since a known save can be lost.
                    const lost = (
                        previousSavedEdition === undefined
                            ? []
                            : saving.chapters
                    )
                        .filter(
                            (chapter) =>
                                chapter.text !== null &&
                                chapter.text !==
                                    previousSavedEdition?.getChapter(chapter.id)
                                        ?.text,
                        )
                        .map((chapter) => ({
                            title: chapter.getTitle(),
                            text: chapter.text ?? '',
                        }));
                    if (lost.length > 0) unsaved.set({ chapters: lost });
                } else {
                    editionFailures++;
                    editionRetry = setTimeout(
                        saveEdition,
                        backoff(editionFailures),
                    );
                }
            } finally {
                savingEdition = false;
                if (editionSaveRequested) {
                    editionSaveRequested = false;
                    editionTimer = debounce(editionTimer, saveEdition);
                }
            }
        }
    }

    async function saveBook() {
        if ($book && !maySave($edition)) {
            setStatus('book', BookSaveStatus.Saved);
            return;
        }
        if ($book) {
            clearTimeout(bookRetry);
            setStatus('book', BookSaveStatus.Saving);
            try {
                await updateBook($book);
                bookFailures = 0;
                setStatus('book', BookSaveStatus.Saved);
            } catch (error) {
                console.error(error);
                setStatus('book', BookSaveStatus.Error);
                if (!isPermanent(error)) {
                    bookFailures++;
                    bookRetry = setTimeout(saveBook, backoff(bookFailures));
                }
            }
        }
    }

    function scheduleSave() {
        if ($edition === undefined) return;
        // If this is the latest edition, keep the book's copy of its metadata
        // in sync. Compare with the book itself rather than the last saved
        // edition, which doesn't exist until the first save completes, so an
        // edit made right after opening a book would never reach the book.
        const cover = $edition.getImage('cover') ?? null;
        if (
            $book &&
            $edition.isLatestEdition($book) &&
            ($book.title !== $edition.getTitle() ||
                ($book.cover ?? null) !== cover ||
                $book.authors.join() !== $edition.getAuthors().join() ||
                $book.description !== $edition.getDescription())
        ) {
            book.set(
                $book
                    .withTitle($edition.getTitle())
                    .withCover(cover)
                    .withAuthors($edition.getAuthors())
                    .withDescription($edition.getDescription()),
            );
        }

        // While saves are being refused, keep saying so until one succeeds.
        if (refused.size === 0) setStatus('edition', BookSaveStatus.Changed);
        editionTimer = debounce(editionTimer, saveEdition);
    }

    $effect(() => {
        // Update when the edition changes.
        void $edition;
        // Each time the book or edition changes, request any new user emails we don't have
        // and add them to the cache.
        if ($book) {
            // Get a list of all of the book, edition, and chapter user IDs that aren't in the editors store.
            retrieveEmails(
                Array.from(
                    new Set([
                        ...$book.uids,
                        ...($edition
                            ? [
                                  ...$edition.uids,
                                  ...$edition.getChapterUIDS(),
                                  ...$edition.chapters.reduce(
                                      (uids: string[], chapter) => [
                                          ...uids,
                                          ...chapter.uids,
                                      ],
                                      [],
                                  ),
                              ]
                            : []),
                    ]),
                ).filter((uid) => !$editors.has(uid)),
            );
        }
    });
    // When the edition changes, update the book and debounce a save.
    $effect(() => {
        // If the changed edition is different from the previously saved one, schedule a save.
        // Untracked: scheduleSave reads and writes the book store, which
        // would otherwise make this effect re-run itself forever whenever
        // the edition's title, cover, authors, or description change.
        if ($edition && $edition !== previousSavedEdition)
            untrack(scheduleSave);
    });
    // When the book changes, debounce a save.
    $effect(() => {
        if ($book) {
            setStatus('book', BookSaveStatus.Changed);
            bookTimer = debounce(bookTimer, saveBook);
        }
    });
</script>

<!-- Do app analytics for Bookish.press -->
<Analytics></Analytics>

<div class="bookish-app">
    <Auth>
        {#if page.route.id !== null && !page.route.id.startsWith('/[bookid]/[[editionid=edition]]')}
            <Header print={page.route.id.endsWith('/print')} />
        {/if}
        <UnsavedNotice reload={discardAndReload} />
        {@render children?.()}
        <Footer />
    </Auth>
</div>

<style>
    /* Custom fonts for app */
    @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;700&family=Noto+Serif:ital,wght@0,400;1,400&display=block');

    .bookish-app {
        display: flex;
        flex-direction: column;
        align-items: center;
        font-weight: 300;
        color: var(--app-font-color);
        font-family: var(--app-font);
        font-size: 14pt;
        background-color: var(--app-background-color);
    }

    :global(:root) {
        /* Define some UI defaults not used in the Bookish theme. */
        --app-font: 'Outfit', sans-serif;
        --app-line-height: 1.7;
        --app-font-size: 16pt;
        --app-text-spacing: 2rem;

        --app-interactive-color: #1b499c;
        --app-background-color: white;
        --app-font-color: black;
        --app-border-color: #444444;
        --app-font-color-inverted: #ffffff;
        --app-muted-color: #989898;
        --app-error-color: rgb(191, 15, 15);

        --app-chrome-background: rgb(244, 244, 244);
        --app-chrome-font-size: 12pt;
        --app-chrome-padding: 0.5em;
        --app-chrome-border-size: 3px;
        --app-chrome-roundedness: 5px;
    }

    :global(.dark) {
        --app-interactive-color: #5f97ff;
        --app-background-color: #050505;
        --app-font-color: white;
        --app-border-color: #353535;
        --app-font-color-inverted: #000000;
        --app-muted-color: #a9a9a9;
        /* Light enough to read as text on the dark background, and to carry
           the dark (inverted) text of the Not saved chip. */
        --app-error-color: rgb(255, 107, 107);
        --app-chrome-background: rgb(46, 46, 46);
    }

    :global(body) {
        background-color: var(--app-background-color) !important;
        margin: 0;
    }

    :global(.firebase-emulator-warning) {
        opacity: 0.05;
        pointer-events: none;
    }

    @keyframes -global-failure {
        0% {
            transform: translate(-2px, 0px);
        }
        50% {
            transform: translate(0px, 0px);
        }
        100% {
            transform: translate(2px, 0px);
        }
    }
</style>
