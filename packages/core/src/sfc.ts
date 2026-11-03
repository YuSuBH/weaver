import { createRequire } from 'node:module';

let vueAvailableOverride: boolean | undefined = undefined;
let svelteAvailableOverride: boolean | undefined = undefined;

/**
 * For testing: manually set whether @vue/compiler-sfc is considered available.
 * Pass undefined to restore automatic detection.
 */
export function setVueAvailableForTest(available: boolean | undefined): void {
  vueAvailableOverride = available;
}

/**
 * For testing: manually set whether svelte/compiler is considered available.
 * Pass undefined to restore automatic detection.
 */
export function setSvelteAvailableForTest(available: boolean | undefined): void {
  svelteAvailableOverride = available;
}

/**
 * Returns true if @vue/compiler-sfc is installed and can be resolved.
 */
export function isVueCompilerAvailable(): boolean {
  if (vueAvailableOverride !== undefined) return vueAvailableOverride;
  try {
    const req = createRequire(import.meta.url);
    req.resolve('@vue/compiler-sfc');
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if svelte/compiler is installed and can be resolved.
 */
export function isSvelteCompilerAvailable(): boolean {
  if (svelteAvailableOverride !== undefined) return svelteAvailableOverride;
  try {
    const req = createRequire(import.meta.url);
    req.resolve('svelte/compiler');
    return true;
  } catch {
    return false;
  }
}

export interface SfcExtractResult {
  scriptText: string;
  parseError: boolean;
}

/**
 * Extract script blocks from a .vue single-file component using @vue/compiler-sfc.
 */
export function extractVueScript(sourceText: string, filePath: string): SfcExtractResult {
  if (!isVueCompilerAvailable()) {
    return { scriptText: '', parseError: false };
  }

  try {
    const req = createRequire(import.meta.url);
    const vueCompiler = req('@vue/compiler-sfc');
    const { descriptor, errors } = vueCompiler.parse(sourceText, { filename: filePath });
    const hasErrors = Boolean(errors && errors.length > 0);

    let scriptText = '';
    if (descriptor.script?.content) {
      scriptText += descriptor.script.content + '\n';
    }
    if (descriptor.scriptSetup?.content) {
      scriptText += descriptor.scriptSetup.content + '\n';
    }

    return { scriptText, parseError: hasErrors };
  } catch {
    return { scriptText: '', parseError: true };
  }
}

/**
 * Extract script blocks from a .svelte component using svelte/compiler.
 */
export function extractSvelteScript(sourceText: string): SfcExtractResult {
  if (!isSvelteCompilerAvailable()) {
    return { scriptText: '', parseError: false };
  }

  try {
    const req = createRequire(import.meta.url);
    const svelteCompiler = req('svelte/compiler');
    const ast = svelteCompiler.parse(sourceText);

    let scriptText = '';
    // ast.module is <script context="module">
    if (ast.module?.content) {
      scriptText += sourceText.slice(ast.module.content.start, ast.module.content.end) + '\n';
    }
    // ast.instance is regular <script>
    if (ast.instance?.content) {
      scriptText += sourceText.slice(ast.instance.content.start, ast.instance.content.end) + '\n';
    }

    return { scriptText, parseError: false };
  } catch {
    return { scriptText: '', parseError: true };
  }
}

