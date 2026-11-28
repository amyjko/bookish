<script>
    import Error from './Error.svelte';
    import { page } from '$app/state';
</script>

{#if page.status === 404}
    <Error title="No book here">
        {page.error?.message ?? 'There’s no book at this address.'} Check the link
        and try again.
    </Error>
{:else}
    <Error title="Couldn’t load this book" error>
        Something went wrong on our end ({page.status}). Reload the page to try
        again.
    </Error>
{/if}
