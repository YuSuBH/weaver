import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const source = resolve(process.cwd(), '../webview/dist');
const target = resolve(process.cwd(), 'dist/webview');
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
