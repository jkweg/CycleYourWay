/** Keeps one-letter Polish words (a, i, o, u, w, z) with the next word, not at the end of a line. */
export const tidy = (text) => text.replace(/(^|[\s(\u00a0])([aiouwz]) /gi, '$1$2\u00a0')
