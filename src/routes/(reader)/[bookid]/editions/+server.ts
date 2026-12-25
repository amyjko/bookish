import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * A book's editions are listed on its contents page. Book previews used to
 * link here, so send anyone who kept the address to that section.
 */
export const GET: RequestHandler = ({ params }) =>
    redirect(307, `/${encodeURIComponent(params.bookid)}#editions`);
