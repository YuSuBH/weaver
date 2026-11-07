import * as assert from 'node:assert';
import * as vscode from 'vscode';

export async function run(): Promise<void> {
  console.log('[Smoke Test] Initializing test in VS Code host...');

  // 1. Ensure extension is loaded
  const ext = vscode.extensions.getExtension('depgraph.depgraph');
  if (ext && !ext.isActive) {
    console.log('[Smoke Test] Activating extension...');
    await ext.activate();
  }

  // 2. Assert command exists
  const allCommands = await vscode.commands.getCommands(true);
  assert.ok(
    allCommands.includes('depgraph.show'),
    'Expected command "depgraph.show" to be registered in VS Code',
  );
  console.log('[Smoke Test] Confirmed "depgraph.show" command is registered.');

  // 3. Execute command and assert it does not throw
  try {
    console.log('[Smoke Test] Executing "depgraph.show"...');
    await vscode.commands.executeCommand('depgraph.show');
    console.log('[Smoke Test] "depgraph.show" executed successfully without throwing.');
  } catch (error) {
    assert.fail(`Executing "depgraph.show" threw an unexpected error: ${error instanceof Error ? error.message : String(error)}`);
  }

  console.log('[Smoke Test] All assertions passed successfully!');
}

