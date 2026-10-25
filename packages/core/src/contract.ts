import { z } from 'zod';

export const UnresolvedReasonSchema = z.enum([
  'file-not-found',
  'alias-unmatched',
  'unsupported-extension',
  'outside-root',
  'non-literal',
  'parse-error',
]);
export type UnresolvedReason = z.infer<typeof UnresolvedReasonSchema>;

export const FileNodeSchema = z.object({
  id: z.string(),
  path: z.string(),
  folder: z.string(),
  category: z.string().nullable(),
  lines: z.number(),
  hash: z.string(),
  fanIn: z.number(),
  fanOut: z.number(),
  reachedByFramework: z.boolean(),
});
export type FileNode = z.infer<typeof FileNodeSchema>;

export const EdgeKindSchema = z.enum(['import', 'reexport', 'dynamic']);
export type EdgeKind = z.infer<typeof EdgeKindSchema>;

export const EdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  kind: EdgeKindSchema,
  typeOnly: z.boolean(),
});
export type Edge = z.infer<typeof EdgeSchema>;

export const FailureExampleSchema = z.object({
  from: z.string(),
  specifier: z.string(),
});
export type FailureExample = z.infer<typeof FailureExampleSchema>;

export const CoverageFailureSchema = z.object({
  reason: UnresolvedReasonSchema,
  count: z.number(),
  examples: z.array(FailureExampleSchema),
});
export type CoverageFailure = z.infer<typeof CoverageFailureSchema>;

export const CoverageReexportsSchema = z.object({
  found: z.number(),
  resolved: z.number(),
});
export type CoverageReexports = z.infer<typeof CoverageReexportsSchema>;

export const CoverageSchema = z.object({
  resolvedInternal: z.number(),
  external: z.number(),
  excluded: z.number(),
  unresolved: z.number(),
  reexports: CoverageReexportsSchema,
  failures: z.array(CoverageFailureSchema),
});
export type Coverage = z.infer<typeof CoverageSchema>;

export const AnalysisStatsSchema = z.object({
  found: z.number(),
  parsed: z.number(),
  skipped: z.number(),
});
export type AnalysisStats = z.infer<typeof AnalysisStatsSchema>;

export const SkippedFileSchema = z.object({
  path: z.string(),
  reason: z.string(),
});
export type SkippedFile = z.infer<typeof SkippedFileSchema>;

export const AnalysisResultSchema = z.object({
  schemaVersion: z.literal(1),
  root: z.string(),
  framework: z.string(),
  files: z.array(FileNodeSchema),
  edges: z.array(EdgeSchema),
  coverage: CoverageSchema,
  stats: AnalysisStatsSchema,
  skipped: z.array(SkippedFileSchema),
});
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

/**
 * Validates unknown data against the AnalysisResult schema.
 * Throws a readable error listing failing paths if validation fails.
 */
export function parseAnalysisResult(json: unknown): AnalysisResult {
  let data = json;
  if (typeof json === 'string') {
    try {
      data = JSON.parse(json);
    } catch (err) {
      throw new Error(`Failed to parse JSON string: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const result = AnalysisResultSchema.safeParse(data);
  if (!result.success) {
    const errorDetails = result.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
        return `  - ${path}: ${issue.message}`;
      })
      .join('\n');
    throw new Error(`AnalysisResult validation failed:\n${errorDetails}`);
  }

  return result.data;
}
