<script lang="ts">
    /**
     * Test-only: sets the book and edition stores the (app) layout provides,
     * as the editor routes do, and shows the save status so tests can watch
     * the save pipeline.
     */
    import {
        getBook,
        getEdition,
        getStatus,
        getUnsaved,
    } from '#lib/components/page/Contexts.js';
    import BookSaveStatus from '#lib/models/book/BookSaveStatus.js';
    import type Book from '#lib/models/book/Book.js';
    import type Edition from '#lib/models/book/Edition.js';

    interface Props {
        book?: Book | undefined;
        edition?: Edition | undefined;
    }

    let { book = undefined, edition = undefined }: Props = $props();

    const bookStore = getBook();
    const editionStore = getEdition();
    const status = getStatus();
    const unsaved = getUnsaved();

    $effect(() => {
        if (book) bookStore.set(book);
    });
    $effect(() => {
        if (edition) editionStore.set(edition);
    });
</script>

<div data-testid="status">{BookSaveStatus[$status]}</div>
<div data-testid="unsaved">{JSON.stringify($unsaved ?? null)}</div>
