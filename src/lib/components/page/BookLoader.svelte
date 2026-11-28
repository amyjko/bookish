<script lang="ts">
    import Loading from '#lib/components/page/Loading.svelte';
    import TitlePage from '#lib/components/page/TitlePage.svelte';
    import Link from '#lib/components/Link.svelte';
    import { onDestroy } from 'svelte';
    import { page } from '$app/state';
    import type Book from '#lib/models/book/Book.js';
    import { getBook, getUser } from '#lib/components/page/Contexts.js';
    import {
        listenToBookWithID as listenToBooksWithID,
        listenToBooksByName as listenToBooksWithName,
    } from '#lib/models/CRUD.js';
    import type { Unsubscribe } from 'firebase/auth';
    interface Props {
        children?: import('svelte').Snippet;
    }

    let { children }: Props = $props();

    let auth = getUser();
    let book = getBook();

    // Keep track of the query updates
    let booksByName: Book[] | undefined = $state(undefined);
    let bookByID: Book | null | undefined = $state(undefined);

    // Merge them together here
    let currentBook = $derived.by(() => {
        // Neither loaded? Current book isn't loaded.
        if (booksByName === undefined && bookByID === undefined)
            return undefined;
        return booksByName !== undefined && booksByName.length > 0
            ? booksByName[0]
            : (bookByID ?? null);
    });

    // Whenever the merge changes, update the book store (updating the whole UI)
    $effect.pre(() => {
        book.set(currentBook ?? undefined);
    });

    // Keep track of listeners to unsubscribe to on page changes.
    let nameUnsub: Unsubscribe | undefined = undefined;
    let idUnsub: Unsubscribe | undefined = undefined;

    function unsub() {
        if (nameUnsub) nameUnsub();
        if (idUnsub) idUnsub();
    }

    // Keep track of any errors, and whether the book is a draft this person
    // can't open (as opposed to missing).
    let error: string | undefined = $state();
    let isPrivate = $state(false);

    function listen() {
        unsub();
        const bookid = page.params.bookid;
        if (bookid === undefined) return;
        try {
            nameUnsub = listenToBooksWithName(
                bookid,
                (books) => (booksByName = books),
                // No access by name is the same as no match by name, unless
                // the book already loaded: then access was just revoked, and
                // the page keeps it so unsaved edits can still be copied.
                () => {
                    if (!booksByName?.length) booksByName = [];
                },
            );
            idUnsub = listenToBooksWithID(
                bookid,
                (book) => (bookByID = book),
                (e) => {
                    // Already loaded? Access was revoked; keep showing it.
                    if (bookByID) return;
                    // A draft this person can't open: say so, rather than
                    // claim it doesn't exist. (Firestore already distinguishes
                    // the two, so this reveals nothing new.)
                    if (e.code === 'permission-denied') {
                        isPrivate = true;
                        bookByID = null;
                    } else error = e.code;
                },
            );
        } catch (err) {
            error = '' + err;
        }
    }

    // When the book id or auth changes and there's a user, update the listener.
    $effect(() => {
        void page.params.bookid;
        if ($auth && $auth.user !== null) listen();
    });

    // When this is unmounted, unset them.
    onDestroy(() => {
        book.set(undefined);
        unsub();
    });
</script>

{#if error}
    <TitlePage title="Couldn’t load this book" error>
        Bookish couldn’t reach this book ({error}). Check your connection and
        reload the page.
    </TitlePage>
{:else if currentBook === null && isPrivate}
    <TitlePage title="A private draft">
        This book is a draft that only its authors can open. If you should be
        one of them, ask its owner to add you as an editor.
        {#snippet actions()}<Link to="/write">Go to your books</Link>{/snippet}
    </TitlePage>
{:else if currentBook === null}
    <TitlePage title="No book here">
        There’s no book at this address. Check the link, or find yours on your
        Write page.
        {#snippet actions()}<Link to="/write">Go to your books</Link>{/snippet}
    </TitlePage>
{:else if currentBook === undefined}
    <Loading />
{:else}
    {@render children?.()}
{/if}
