<script lang="ts">
    /** Test-only: provides the unsaved-text context around the notice. */
    import { setContext, untrack } from 'svelte';
    import { writable } from 'svelte/store';
    import UnsavedNotice from '#lib/components/page/UnsavedNotice.svelte';
    import {
        UNSAVED,
        type UnsavedChanges,
    } from '#lib/components/page/Contexts.js';

    interface Props {
        changes: UnsavedChanges | undefined;
        reload: () => void;
    }

    let { changes, reload }: Props = $props();
    // Tests render once with fixed changes.
    setContext(UNSAVED, writable(untrack(() => changes)));
</script>

<UnsavedNotice {reload} />
