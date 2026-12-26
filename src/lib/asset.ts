/**
 * Address of a file in public/. Relative to the page, because itch.io serves the game from a subfolder.
 * @param path starts with a slash
 */
export const asset = (path: string): string => `.${path}`;
