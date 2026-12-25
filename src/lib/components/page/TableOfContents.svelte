<script lang="ts">
    import Instructions from '#lib/components/page/Instructions.svelte';
    import TableOfContentsRow from './TableOfContentsRow.svelte';
    import ChapterIDs from '#lib/models/book/ChapterID.js';
    import Page from '#lib/components/page/Page.svelte';
    import Header from '#lib/components/page/Header.svelte';
    import Outline from '#lib/components/page/Outline.svelte';
    import Link from '#lib/components/Link.svelte';
    import SubdomainEditor from '#lib/components/page/SubdomainEditor.svelte';
    import Description from './Description.svelte';
    import Acknowledgements from './Acknowledgements.svelte';
    import License from '#lib/components/page/License.svelte';
    import Authors from '#lib/components/page/Authors.svelte';
    import TextEditor from '#lib/components/editor/TextEditor.svelte';
    import Toggle from '#lib/components/editor/Toggle.svelte';
    import {
        getUser,
        getBase,
        getBook,
        getEdition,
        isBookEditable,
        isEditionEditable,
        isEditionPartiallyEditable,
        setChapter,
    } from './Contexts';
    import Muted from './Muted.svelte';
    import Button from '../app/Button.svelte';
    import DownloadEPUB from './DownloadEPUB.svelte';
    import PageHeader from './PageHeader.svelte';
    import Rows from './Rows.svelte';
    import PageParagraph from './PageParagraph.svelte';
    import Note from '../editor/Note.svelte';
    import Permissions from '../editor/Permissions.svelte';
    import Publish from './Publish.svelte';
    import { onMount } from 'svelte';
    import Editions from './Editions.svelte';
    import EditableHeader from './EditableHeader.svelte';

    let auth = getUser();
    let book = getBook();
    let edition = getEdition();
    let base = getBase();
    let editable = isEditionEditable();

    function getProgressDescription(progress: null | number) {
        if (progress === null) return '';
        else if (progress === 0) return '';
        else if (progress < 30) return '; just started';
        else if (progress < 70) return '; halfway';
        else if (progress < 95) return '; almost done';
        else return '; done';
    }

    // Get the chapter progress
    let progressStorage =
        typeof localStorage !== 'undefined'
            ? localStorage.getItem('chapterProgress')
            : null;
    let progress = progressStorage === null ? {} : JSON.parse(progressStorage);

    // Is there a colon? Let's make a subtitle
    let fullTitle = $derived($edition?.getTitle() ?? '');
    let colon = $derived(fullTitle.indexOf(':'));
    let title = $derived(
        colon >= 0 ? fullTitle.substring(0, colon).trim() : fullTitle,
    );
    let subtitle: string | undefined = $derived(
        colon >= 0 ? fullTitle.substring(colon + 1).trim() : undefined,
    );
    let waitingForChapter = false;

    function addChapter() {
        if ($edition) edition.set($edition.withNewChapter());
    }

    /** Doing this on mount allows for prerendering an an update. */
    let bookURL = $state('…');
    onMount(() => {
        bookURL = location.protocol + '//' + location.host + location.pathname;
    });
</script>

{#if $edition}
    <Page title={$edition.getTitle()}>
        <Header
            editable={isEditionEditable()}
            label="Book title"
            getImage={() => $edition?.getImage('cover') ?? null}
            setImage={(embed) =>
                $edition
                    ? edition.set($edition.withImage('cover', embed))
                    : undefined}
            header={title}
            id="toc"
            {subtitle}
            tags={$edition.getTags()}
            save={(text) =>
                $edition ? edition.set($edition.withTitle(text)) : undefined}
        >
            {#snippet before()}
                {#if editable}
                    <SubdomainEditor />
                {/if}
            {/snippet}
            {#snippet outline()}
                <Outline
                    previous={null}
                    next={$edition.getNextChapterID('', editable)}
                />
            {/snippet}
            {#snippet after()}
                <div>
                    <Authors
                        editable={isBookEditable()}
                        authors={$edition.getAuthors()}
                        add={() =>
                            $edition
                                ? edition.set($edition.withAuthor(''))
                                : undefined}
                        edit={(index, text) =>
                            $edition
                                ? edition.set(
                                      $edition.withAuthorName(index, text),
                                  )
                                : undefined}
                        remove={(index) =>
                            $edition
                                ? edition.set($edition.withoutAuthor(index))
                                : undefined}
                        editors={$edition.isEdited()}
                    />
                    <Note>{$edition.getEditionLabel()} edition</Note>
                </div>
            {/snippet}
        </Header>

        <Instructions {editable}>
            Edit this book's cover image, ID, title, and authors above. The book
            ID appears in the book's URL (e.g., bookish.press/<em>bookid</em>).
        </Instructions>

        <Description />

        <Instructions {editable}>
            This will appear on the <Link to="/read">book browsing</Link>
            page and in your table of contents. Write an informative description of
            what your book is about.
        </Instructions>

        <Instructions {editable}>
            Add, remove, and reorder chapters here. You can add optional book
            sections to each chapter, toggle chapters as numbered/unnumbered or
            published/forthcoming. Click the title to edit the chapter.
        </Instructions>

        <PageHeader id="chapters"
            >Chapters{#if editable}&nbsp;<Button
                    tooltip="add empty chapter"
                    disabled={waitingForChapter}
                    command={addChapter}>+ chapter</Button
                >{/if}</PageHeader
        >

        <Rows>
            {#each $edition.getChapters() as chapter}
                {const chapterID = $derived(chapter.getID())}
                {const readingTime = $derived(chapter.getReadingTime($edition))}
                {const readingEstimate = $derived(
                    readingTime === undefined
                        ? '...'
                        : readingTime === null
                          ? 'Forthcoming'
                          : readingTime < 5
                            ? '<5 min read'
                            : readingTime < 60
                              ? '~' +
                                Math.floor(readingTime / 5) * 5 +
                                ' min read'
                              : '~' +
                                Math.floor(readingTime / 60) +
                                ' hour read'
                )}
                {const section = $derived(chapter.getSection())}
                {const etc = $derived(
                    readingEstimate +
                    (!chapter.isForthcoming()
                        ? getProgressDescription(
                              chapterID in progress
                                  ? progress[chapterID]
                                  : null,
                          )
                        : '')
                )}

                <TableOfContentsRow
                    {chapter}
                    number={$edition.getChapterNumber(chapterID)}
                    forthcoming={chapter.isForthcoming()}
                >
                    {#snippet annotation()}
                        <span>
                            {#if editable}
                                <TextEditor
                                    label={'Chapter section editor'}
                                    text={section ? section : ''}
                                    placeholder="section"
                                    valid={() => undefined}
                                    save={(text) =>
                                        setChapter(
                                            edition,
                                            chapter,
                                            chapter.withSection(text),
                                        )}
                                />
                            {:else if section}{section}{/if}
                            {#if !editable && $auth !== undefined && $auth.user !== null && chapter.uids.includes($auth.user.uid)}
                                You can edit this chapter.
                            {/if}
                        </span>
                    {/snippet}
                    {#snippet etc()}
                        <span class="etc">
                            <Muted>
                                {#if editable}
                                    <Toggle
                                        on={chapter.isForthcoming()}
                                        save={(on) =>
                                            setChapter(
                                                edition,
                                                chapter,
                                                chapter.asForthcoming(on),
                                            )}
                                    >
                                        {etc}
                                    </Toggle>
                                {:else}
                                    {etc}
                                {/if}
                            </Muted>
                        </span>
                    {/snippet}
                </TableOfContentsRow>
            {/each}
            {#if $edition.hasReferences() || editable}
                <TableOfContentsRow chapter={ChapterIDs.ReferencesID}>
                    {#snippet annotation()}
                        <span>Everything cited</span>
                    {/snippet}
                </TableOfContentsRow>
            {/if}
            {#if ($edition.getGlossary() && Object.keys($edition.getGlossary()).length > 0) || editable}
                <TableOfContentsRow chapter={ChapterIDs.GlossaryID}>
                    {#snippet annotation()}
                        <span>Definitions</span>
                    {/snippet}
                </TableOfContentsRow>
            {/if}
            <TableOfContentsRow chapter={ChapterIDs.IndexID}>
                {#snippet annotation()}
                    <span>Common words and where they are</span>
                {/snippet}
            </TableOfContentsRow>
            <TableOfContentsRow chapter={ChapterIDs.SearchID}>
                {#snippet annotation()}
                    <span>Find where words occur</span>
                {/snippet}
            </TableOfContentsRow>

            <TableOfContentsRow chapter={ChapterIDs.MediaID}>
                {#snippet annotation()}
                    <span>Images and video in the book</span>
                {/snippet}
            </TableOfContentsRow>
            {#if editable}
                <TableOfContentsRow chapter={ChapterIDs.UnknownID}>
                    {#snippet annotation()}
                        <span>Customize bad links</span>
                    {/snippet}
                </TableOfContentsRow>
            {/if}
        </Rows>

        <Acknowledgements />
        <License />

        <!-- Both of these are ways of getting the book off the screen, so
             neither belongs on a printed page: one points at the print view you
             would already be looking at, and the other is a dropdown, a
             checkbox and a button. -->
        <div class="screen-only">
            <EditableHeader id="print" label="Edit print header" />

            <Instructions {editable}>
                This link will generate the entire book on a single page,
                suitable for printing.
            </Instructions>

            <PageParagraph>
                Want to print this book or generate a PDF? See <Link
                    to="{$base}/print">all chapters on a single page</Link
                > and then print or export. Long books can take some time to render.
            </PageParagraph>
        </div>

        <div class="screen-only">
            <EditableHeader id="epub" label="Edit e-book header" />

            <Instructions {editable}>
                This builds an EPUB in the reader's browser. Nothing is uploaded
                and no server is involved.
            </Instructions>

            <PageParagraph>
                Reading on an e-reader? Build an EPUB of this book. Images are
                shrunk to fit the size you choose, so pick the one closest to
                your device. Long books with many images can take a minute.
            </PageParagraph>

            <DownloadEPUB />
        </div>

        <EditableHeader id="citation" label="Edit citation header" />

        <Instructions {editable}>
            This citation is created from the current authors, title, and date.
        </Instructions>

        <!-- Book citation -->
        <PageParagraph>
            {$edition.getAuthorsText()} ({new Date().getFullYear()}).
            <em>{$edition.getTitle()}</em>. {bookURL},
            <em>retrieved {new Date().toLocaleDateString('en-US')}</em>.
        </PageParagraph>

        {#if $book}
            <PageHeader id="editions">Editions</PageHeader>
            <Editions editors={false} />
        {/if}

        {#if editable && $edition}
            <PageHeader id="publish">Publish</PageHeader>
            <Publish />
            <PageHeader id="analytics">Analytics</PageHeader>
            <Instructions {editable}
                >Want to use Google Analytics to track traffic? Enter your tag
                ID here.</Instructions
            >
            <TextEditor
                label={'Google Analytics ag'}
                text={$edition.gtagid ?? ''}
                placeholder="gtag ID"
                valid={() => undefined}
                save={(text) =>
                    $edition
                        ? edition.set(
                              $edition.withGTag(
                                  text.length === 0 ? null : text,
                              ),
                          )
                        : undefined}
            />
            <PageHeader id="theme">Theme</PageHeader>
            <Instructions {editable}
                >Customize <Link to="{$base}/theme">this book's theme</Link> to match
                its tone.</Instructions
            >
        {/if}

        {#if $book && (editable || isEditionPartiallyEditable())}
            <PageHeader id="editors">Editors</PageHeader>
            <Instructions {editable}>
                These authors can edit this edition and its chapters. To give
                book-level permissions, edit the book editors on the <Link
                    to="/write/{$book.getID()}/editions">editions</Link
                >
                page. To give chapter-level permissions, navigate to the chapter.
            </Instructions>
            <Permissions
                uids={$edition.uids}
                inheriteduids={$book.uids}
                atleastone={false}
                writable={editable}
                change={(uids) =>
                    $edition
                        ? edition.set($edition.withEditors(uids))
                        : undefined}
            />
        {/if}
    </Page>
{/if}

<style>
    .etc {
        white-space: nowrap;
    }

    @media print {
        .screen-only {
            display: none;
        }
    }
</style>
