import * as path from 'node:path';
import * as fs from 'node:fs';
import { runTests } from '@vscode/test-electron';
import * as esbuild from 'esbuild';

function findLocalVsCode(): string | undefined {
  if (process.env.VSCODE_EXECUTABLE_PATH && fs.existsSync(process.env.VSCODE_EXECUTABLE_PATH)) {
    return process.env.VSCODE_EXECUTABLE_PATH;
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const userCode = path.join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe');
    if (fs.existsSync(userCode)) return userCode;
    const programFilesCode = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe');
    if (fs.existsSync(programFilesCode)) return programFilesCode;
  } else if (process.platform === 'darwin') {
    const macCode = '/Applications/Visual Studio Code.app/Contents/MacOS/Electron';
    if (fs.existsSync(macCode)) return macCode;
  }
  return undefined;
}

async function main(): Promise<void> {
  try {
    // When run from an Electron terminal (e.g. VS Code / Antigravity), ELECTRON_RUN_AS_NODE is set.
    // We must unset it so Code.exe launches as VS Code, not as a raw Node.js script runner.
    delete process.env.ELECTRON_RUN_AS_NODE;

    const extensionRoot = path.resolve(__dirname, '../../');
    const testSuiteSource = path.resolve(__dirname, 'suite/index.ts');
    const testSuiteOutput = path.resolve(extensionRoot, 'dist/test/smoke.js');
    const fixtureWorkspace = path.resolve(__dirname, '../fixtures/smoke-workspace');

    // 1. Ensure test suite is compiled to CJS bundle for VS Code extension host
    console.log('[Smoke Test Launcher] Compiling smoke test suite bundle...');
    await esbuild.build({
      entryPoints: [testSuiteSource],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['vscode'],
      outfile: testSuiteOutput,
    });

    if (!fs.existsSync(path.resolve(extensionRoot, 'dist/extension.js'))) {
      throw new Error('Extension has not been built yet. Run build first.');
    }

    const localExecutable = findLocalVsCode();
    if (localExecutable) {
      console.log(`[Smoke Test Launcher] Using existing local VS Code: ${localExecutable}`);
    } else {
      console.log('[Smoke Test Launcher] No local VS Code found; downloading test instance...');
    }

    console.log('[Smoke Test Launcher] Launching VS Code with test fixture...');
    console.log(`[Smoke Test Launcher] Workspace: ${fixtureWorkspace}`);

    // 2. Launch VS Code with fixture workspace
    await runTests({
      vscodeExecutablePath: localExecutable,
      timeout: 120_000,
      extensionDevelopmentPath: extensionRoot,
      extensionTestsPath: testSuiteOutput,
      launchArgs: [
        fixtureWorkspace,
        '--disable-extensions',
      ],
    });

    console.log('[Smoke Test Launcher] Smoke test completed successfully!');
  } catch (err) {
    console.error('[Smoke Test Launcher] Failed to run smoke test:', err);
    process.exit(1);
  }
}

void main();
