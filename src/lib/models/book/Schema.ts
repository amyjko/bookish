/**
 * The JSON Schema of a book.json, exported as bookish-press/Schema for tools
 * that validate books with a JSON Schema validator. It is generated from
 * LocalEditionSchema, which is the source of truth; validate with that
 * directly where zod is available.
 *
 * Not exported from the package entry: generating it loads zod, which bound
 * books don't need.
 */
import * as z from 'zod';
import { LocalEditionSchema } from './EditionSchema.js';

const Schema = z.toJSONSchema(LocalEditionSchema, {
    target: 'draft-7',
    io: 'input',
});

export default Schema;
