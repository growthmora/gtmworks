// Draws the line of Arabic in the work sandbox image's own Chromium and prints what it measured as one JSON line (#392).
// Run inside the image by scripts/check-work-sandbox.mjs, which compares the answer with the expected values.

import { spawn } from 'node:child_process';
import { measureArabic } from './measure-arabic.mjs';

const [page = 'file:///tmp/check/arabic.html', shot = '/tmp/check/arabic.png'] = process.argv.slice(2);
const profile = '/tmp/check/profile';

const chromium = spawn('chromium', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${profile}`, page], { stdio: 'ignore' });
const measured = await measureArabic(profile, shot);
chromium.kill();

process.stdout.write(`${JSON.stringify(measured)}\n`);
