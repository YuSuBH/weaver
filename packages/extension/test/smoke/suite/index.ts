import * as assert from 'node:assert';
import * as vscode from 'vscode';

export async function run(): Promise<void> {
  console.log('[Smoke Test] Initializing test in VS Code host...');

  // 1. Ensure extension is loaded
  const ext = vscode.extensions.getExtension('YuSuBH.weaver-code-graph');
  if (ext && !ext.isActive) {
    console.log('[Smoke Test] Activating extension...');
    await ext.activate();
  }

  // 2. Assert command exists
  const allCommands = await vscode.commands.getCommands(true);
  assert.ok(
    allCommands.includes('weaver.show'),
    'Expected command "weaver.show" to be registered in VS Code',
  );
  console.log('[Smoke Test] Confirmed "weaver.show" command is registered.');

  // 3. Execute command and assert it does not throw
  try {
    console.log('[Smoke Test] Executing "weaver.show"...');
    await vscode.commands.executeCommand('weaver.show');
    console.log('[Smoke Test] "weaver.show" executed successfully without throwing.');
  } catch (error) {
    assert.fail(`Executing "weaver.show" threw an unexpected error: ${error instanceof Error ? error.message : String(error)}`);
  }

  console.log('[Smoke Test] All assertions passed successfully!');
}

