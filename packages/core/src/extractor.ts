/**
 * Phase 1B – Import Extraction
 *
 * Parses a single source file and returns every import / re-export /
 * dynamic-import / require specifier in source order, along with enough metadata to
 * later classify each edge.
 */

import ts from 'typescript';
import * as path from 'node:path';
import { extractVueScript, extractSvelteScript } from './sfc.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ImportKind = 'import' | 'reexport' | 'dynamic' | 'require';

export interface ExtractedImport {
  /** Raw module specifier string, e.g. './utils' or 'lodash' */
  specifier: string;
  kind: ImportKind;
  /**
   * True when the import carries no runtime value:
   * - `import type` declarations
   * - `export type` declarations
   * - `import { type X }` where EVERY named binding is type-only
   */
  typeOnly: boolean;
}

/** Represents a dynamic import or require with a non-literal argument – not resolvable. */
export interface NonLiteralDynamic {
  kind: 'non-literal';
}

export type ParsedImport = ExtractedImport | NonLiteralDynamic;

export interface ExtractResult {
  imports: ParsedImport[];
  /** True when the file itself failed to parse (diagnostic errors). */
  parseError: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Choose ScriptKind from the file extension. */
function scriptKindFromPath(filePath: string): ts.ScriptKind {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.ts':
    case '.mts':
    case '.cts':
      return ts.ScriptKind.TS;
    case '.tsx':
      return ts.ScriptKind.TSX;
    case '.js':
    case '.mjs':
    case '.cjs':
      return ts.ScriptKind.JS;
    case '.jsx':
      return ts.ScriptKind.JSX;
    default:
      return ts.ScriptKind.Unknown;
  }
}

/** Extract the literal string value from a StringLiteral or NoSubstitutionTemplateLiteral. */
function getLiteralValue(node: ts.Node): string | undefined {
  if (ts.isStringLiteral(node)) return node.text;
  if (ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return undefined;
}

/**
 * Returns true if every named binding in an ImportClause is `type`-only,
 * i.e. `import { type A, type B }`.
 */
function allNamedBindingsAreTypeOnly(clause: ts.ImportClause): boolean {
  if (!clause.namedBindings) return false;
  if (!ts.isNamedImports(clause.namedBindings)) return false;
  const elements = clause.namedBindings.elements;
  if (elements.length === 0) return false;
  return elements.every((el) => el.isTypeOnly);
}

// ---------------------------------------------------------------------------
// Visitor
// ---------------------------------------------------------------------------

/** Walk a node and its children looking for dynamic import() and require() expressions. */
function collectDynamicAndRequireImports(node: ts.Node, results: ParsedImport[]): void {
  // Stack-based traversal to avoid recursion.
  const stack: ts.Node[] = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;

    if (ts.isCallExpression(current)) {
      if (current.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const args = current.arguments;
        if (args.length >= 1) {
          const literal = getLiteralValue(args[0]);
          if (literal !== undefined) {
            results.push({ specifier: literal, kind: 'dynamic', typeOnly: false });
          } else {
            results.push({ kind: 'non-literal' });
          }
        }
      } else if (ts.isIdentifier(current.expression) && current.expression.text === 'require') {
        const args = current.arguments;
        if (args.length === 1) {
          const literal = getLiteralValue(args[0]);
          if (literal !== undefined) {
            results.push({ specifier: literal, kind: 'require', typeOnly: false });
          } else {
            results.push({ kind: 'non-literal' });
          }
        } else {
          results.push({ kind: 'non-literal' });
        }
      }
    }

    // Visit children (push in reverse so left-to-right order).
    const children: ts.Node[] = [];
    current.forEachChild((child) => {
      children.push(child);
    });
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push(children[i]);
    }
  }
}

function parseScriptAst(sourceText: string, filePath: string, scriptKind: ts.ScriptKind): ExtractResult {
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.ESNext,
    /* setParentNodes */ true,
    scriptKind,
  );

  const parseError =
    ((sourceFile as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics?.length ?? 0) > 0;

  const results: ParsedImport[] = [];

  // Walk top-level statements for static imports / re-exports.
  for (const statement of sourceFile.statements) {
    // TypeScript `import x = require('...')`
    if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)) {
      const expr = statement.moduleReference.expression;
      const literal = expr ? getLiteralValue(expr) : undefined;
      if (literal !== undefined) {
        results.push({ specifier: literal, kind: 'require', typeOnly: false });
      } else {
        results.push({ kind: 'non-literal' });
      }
      continue;
    }

    // import ... from 'specifier'
    // import type ... from 'specifier'
    if (ts.isImportDeclaration(statement) && statement.moduleSpecifier) {
      const specifier = getLiteralValue(statement.moduleSpecifier);
      if (specifier === undefined) {
        continue;
      }

      const clause = statement.importClause;
      let typeOnly = false;

      if (clause) {
        if (clause.isTypeOnly) {
          typeOnly = true;
        } else if (allNamedBindingsAreTypeOnly(clause)) {
          typeOnly = true;
        }
      }

      results.push({ specifier, kind: 'import', typeOnly });
      continue;
    }

    // export * from 'specifier'
    // export { a, b } from 'specifier'
    // export * as ns from 'specifier'
    // export type { … } from 'specifier'
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      const specifier = getLiteralValue(statement.moduleSpecifier);
      if (specifier === undefined) continue;

      const typeOnly = statement.isTypeOnly ?? false;
      results.push({ specifier, kind: 'reexport', typeOnly });
      continue;
    }
  }

  // Walk the entire AST for dynamic import() and require() expressions.
  collectDynamicAndRequireImports(sourceFile, results);

  return { imports: results, parseError };
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Parse `sourceText` as a TypeScript/JavaScript source file (or single-file
 * component like .vue / .svelte) and extract all imports, re-exports,
 * dynamic imports, and require calls in source order.
 *
 * @param sourceText  Raw text of the file.
 * @param filePath    Absolute or relative path (used to pick ScriptKind and SFC handling).
 */
export function parseImports(sourceText: string, filePath: string): ExtractResult {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.vue') {
    const sfc = extractVueScript(sourceText, filePath);
    const res = parseScriptAst(sfc.scriptText, filePath + '.tsx', ts.ScriptKind.TSX);
    return {
      imports: res.imports,
      parseError: sfc.parseError || res.parseError,
    };
  }

  if (ext === '.svelte') {
    const sfc = extractSvelteScript(sourceText);
    const res = parseScriptAst(sfc.scriptText, filePath + '.tsx', ts.ScriptKind.TSX);
    return {
      imports: res.imports,
      parseError: sfc.parseError || res.parseError,
    };
  }

  const scriptKind = scriptKindFromPath(filePath);
  return parseScriptAst(sourceText, filePath, scriptKind);
}
