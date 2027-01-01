declare module '*.peggy' {
  export function parse(source: string): import('./interpret.ts').Node[];
}
