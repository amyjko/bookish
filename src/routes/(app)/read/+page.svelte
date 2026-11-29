<script lang="ts">
    import { listenToPublishedBooks } from '#lib/models/CRUD.js';
    import type Book from '#lib/models/book/Book.js';
    import { onMount } from 'svelte';
    import Feedback from '#lib/components/app/Feedback.svelte';
    import Lead from '#lib/components/app/Lead.svelte';
    import Paragraph from '#lib/components/app/Paragraph.svelte';
    import Large from '#lib/components/app/Large.svelte';
    import BookList from '#lib/components/app/BookList.svelte';
    import Link from '#lib/components/app/Link.svelte';

    let books: Book[] | undefined = $state(undefined);
    let error: string | undefined = $state(undefined);

    function updateBooks(latestBooks: Book[]) {
        books = latestBooks;
    }

    // Get the books when the component loads, stop listening on unmount.
    onMount(() => {
        try {
            return listenToPublishedBooks(
                updateBooks,
                (e) => (error = `Couldn't load books (${e.code}).`),
            );
        } catch (err) {
            error = '' + err;
        }
    });
</script>

<Lead><Large>Read</Large> something.</Lead>

<Paragraph
    >See <Link to="https://faculty.washington.edu/ajko/books/" external
        >Amy's books</Link
    > for other examples.</Paragraph
>

{#if error !== undefined}
    <Feedback error>{error}</Feedback>
{:else if books === undefined}
    <Feedback>Loading books...</Feedback>
{:else if books.length === 0}
    <Paragraph>There are no published books.</Paragraph>
{:else}
    <BookList {books} write={false} />
{/if}
