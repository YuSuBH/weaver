/**
 * Phase 1B – Import Extraction
 *
 * Parses a single source file and returns every import / re-export /
 * dynamic-import specifier in source order, along with enough metadata to
 * later classify each edge.
 */

import ts from 'typescript';
import * as path from 'node:path';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ImportKind = 'import' | 'reexport' | 'dynamic';

export interface ExtractedImport {
  /** Raw module specifier string, e.g. './utils' or 'react' */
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

/** Represents a dynamic import with a non-literal argument – not resolvable. */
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

/** Walk a node and its children looking for dynamic import() call expressions. */
function collectDynamicImports(node: ts.Node, results: ParsedImport[]): void {
  // Stack-based traversal to avoid recursion.
  const stack: ts.Node[] = [node];
  while (stack.length > 0) {
    const current = stack.pop()!;

    if (
      ts.isCallExpression(current) &&
      current.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const args = current.arguments;
      if (args.length >= 1) {
        const arg = args[0];
        const literal = getLiteralValue(arg);
        if (literal !== undefined) {
          results.push({ specifier: literal, kind: 'dynamic', typeOnly: false });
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

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Parse `sourceText` as a TypeScript/JavaScript source file and extract all
 * imports, re-exports, and dynamic imports in source order.
 *
 * @param sourceText  Raw text of the file.
 * @param filePath    Absolute or relative path (used only to pick ScriptKind).
 */
export function parseImports(sourceText: string, filePath: string): ExtractResult {
  const scriptKind = scriptKindFromPath(filePath);

  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.ESNext,
    /* setParentNodes */ true,
    scriptKind,
  );

  // parseDiagnostics is an internal property not exposed in the public TS types.
  const parseError =
    ((sourceFile as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics?.length ?? 0) > 0;

  const results: ParsedImport[] = [];

  // Walk top-level statements for static imports / re-exports.
  for (const statement of sourceFile.statements) {
    // -----------------------------------------------------------------------
    // import ... from 'specifier'
    // import type ... from 'specifier'
    // -----------------------------------------------------------------------
    if (ts.isImportDeclaration(statement) && statement.moduleSpecifier) {
      const specifier = getLiteralValue(statement.moduleSpecifier);
      if (specifier === undefined) {
        // Non-literal module specifier in a static import – very unusual, skip.
        continue;
      }

      const clause = statement.importClause;
      let typeOnly = false;

      if (clause) {
        if (clause.isTypeOnly) {
          // `import type …`
          typeOnly = true;
        } else if (allNamedBindingsAreTypeOnly(clause)) {
          // `import { type A, type B }` – all bindings are type-only
          typeOnly = true;
        }
      }

      results.push({ specifier, kind: 'import', typeOnly });
      continue;
    }

    // -----------------------------------------------------------------------
    // export * from 'specifier'
    // export { a, b } from 'specifier'
    // export * as ns from 'specifier'
    // export type { … } from 'specifier'
    // -----------------------------------------------------------------------
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      const specifier = getLiteralValue(statement.moduleSpecifier);
      if (specifier === undefined) continue;

      const typeOnly = statement.isTypeOnly ?? false;
      results.push({ specifier, kind: 'reexport', typeOnly });
      continue;
    }
  }

  // Walk the entire AST for dynamic import() expressions (they can appear
  // anywhere – inside function bodies, ternaries, etc.).
  collectDynamicImports(sourceFile, results);

  return { imports: results, parseError };
}
