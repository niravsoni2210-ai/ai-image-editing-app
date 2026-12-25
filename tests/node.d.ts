// The few Node functions the unit tests use, declared here so Node's types do not leak into the app's code.
declare module 'child_process' { export function execFileSync(cmd: string, args: string[]): Uint8Array & { toString(): string } }
declare module 'fs' { export function mkdtempSync(p: string): string; export function writeFileSync(p: string, d: unknown): void }
declare module 'os' { export function tmpdir(): string } declare module 'path' { export function join(...p: string[]): string }
declare const Buffer: { from(b: ArrayBuffer): Uint8Array };
