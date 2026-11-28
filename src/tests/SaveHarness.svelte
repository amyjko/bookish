<script lang="ts">
    /** Test-only: mounts the (app) layout around a SaveProbe. */
    import AppLayout from '../routes/(app)/+layout.svelte';
    import SaveProbe from './SaveProbe.svelte';
    import type Book from '#lib/models/book/Book.js';
    import type Edition from '#lib/models/book/Edition.js';

    interface Props {
        book?: Book | undefined;
        edition?: Edition | undefined;
    }

    let { book = undefined, edition = undefined }: Props = $props();
</script>

<AppLayout>
    <SaveProbe {book} {edition} />
</AppLayout>
