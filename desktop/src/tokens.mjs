// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/** gtmworks's own values (app/tokens.css): the file itself, beside the program once it is packaged, never a copy that could drift. */
export const tokens = readFileSync(app.isPackaged ? join(process.resourcesPath, 'tokens.css') : join(import.meta.dirname, '../../app/tokens.css'), 'utf8');
/** What is painted before a page has drawn itself. */
export const canvas = /--gw-bg-chrome: (#[0-9A-F]{6})/i.exec(tokens)?.[1] ?? '';
