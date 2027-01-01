// Node で動かすときは、文法をその場で読み取り方に変える。ページでは、組み立てるときに済ませてある。
import { readFileSync } from 'node:fs';
import peggy from 'peggy';
import type { Node } from './interpret.ts';

export const grammar = () => readFileSync(new URL('slop.peggy', import.meta.url), 'utf8');
const parser = peggy.generate(grammar());
export const parse = (source: string): Node[] => parser.parse(source);
