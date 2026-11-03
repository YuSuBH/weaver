import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { parseAnalysisResult, type AnalysisResult } from '@depgraph/core';

export class CacheManager {
  private readonly storageUri: vscode.Uri;

  constructor(context: vscode.ExtensionContext) {
    this.storageUri = context.globalStorageUri;
  }

  private key(rootPath: string): string {
    const norm = rootPath.replace(/\\/g, '/').toLowerCase();
    return crypto.createHash('sha1').update(norm).digest('hex');
  }

  private cacheFilePath(rootPath: string): string {
    return path.join(this.storageUri.fsPath, `${this.key(rootPath)}.json`);
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.storageUri.fsPath)) {
      fs.mkdirSync(this.storageUri.fsPath, { recursive: true });
    }
  }

  public get(rootPath: string): AnalysisResult | undefined {
    try {
      const file = this.cacheFilePath(rootPath);
      if (!fs.existsSync(file)) return undefined;

      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);

      // Check schemaVersion (accepts 1 or 2, migrated by parseAnalysisResult)
      if (parsed.schemaVersion !== 1 && parsed.schemaVersion !== 2) {
        return undefined;
      }

      return parseAnalysisResult(parsed);
    } catch {
      return undefined;
    }
  }

  public set(rootPath: string, result: AnalysisResult): void {
    try {
      this.ensureDir();
      const file = this.cacheFilePath(rootPath);
      fs.writeFileSync(file, JSON.stringify(result), 'utf8');
    } catch {
      // ignore write errors
    }
  }

  public clear(): void {
    try {
      if (fs.existsSync(this.storageUri.fsPath)) {
        const files = fs.readdirSync(this.storageUri.fsPath);
        for (const file of files) {
          if (file.endsWith('.json')) {
            fs.unlinkSync(path.join(this.storageUri.fsPath, file));
          }
        }
      }
    } catch {
      // ignore
    }
  }
}

