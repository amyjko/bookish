import { render } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import TitlePage from '#lib/components/page/TitlePage.svelte';

const text = (t: string) =>
    createRawSnippet(() => ({ render: () => `<span>${t}</span>` }));

test('a title page is neutral by default', () => {
    const screen = render(TitlePage, {
        props: { title: 'Coming soon', children: text('Not yet.') },
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'Coming soon',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.container.querySelector('.error')).toBeNull();
});

test('only an error title page is announced and colored as one', () => {
    const screen = render(TitlePage, {
        props: { title: 'Couldn’t load', error: true, children: text('Oops.') },
    });
    expect(screen.getByRole('alert').textContent).toContain('Couldn’t load');
    expect(screen.container.querySelector('.error')).not.toBeNull();
});
