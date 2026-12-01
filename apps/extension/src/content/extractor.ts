import { extractArticle, isPdfDocument } from '@memory-catch/extract';

/** Same cap as MAX_CAPTURE_TEXT_CHARS in the contract (inlined to keep this injected script small). */
const MAX_CHARS = 500_000;

/**
 * Injected on demand (chrome.scripting) into a tab being captured. Defines a
 * global the background calls right after injection; it reads the page the user
 * is looking at (including logged-in and client-rendered content).
 */
(globalThis as unknown as { __memoryCatchExtract: () => unknown }).__memoryCatchExtract = () => {
  if (isPdfDocument(document)) return { kind: 'pdf' };
  return { kind: 'html', ...extractArticle(document, { maxChars: MAX_CHARS }) };
};
