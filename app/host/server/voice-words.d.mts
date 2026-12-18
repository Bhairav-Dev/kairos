// Types for the window, which shares these with the host (src/lib/voice-text.ts).
export function spokenText(markdown: string): string;
export function sentences(text: string, final?: boolean, max?: number): { done: string[]; rest: string };
export function numberWords(text: string): string;
export function wholeWords(n: number | string): string;
