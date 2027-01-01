// 持って帰った部屋には、ほかの階がない。ほかの階への道を、公開している館への道に替える。
import { ROOMS } from './rooms.ts';
import { HALL } from './sill.ts';

const PAGES = new Set([...ROOMS.map(({ page }) => page), 'annex.html']);
export const outward = (text: string, self: string) => text.replace(/(['"])([a-z]+\.html)\1/g, (whole, quote, page) => PAGES.has(page) && page !== self ? `${quote}${HALL}${page}${quote}` : whole);
