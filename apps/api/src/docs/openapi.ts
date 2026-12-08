import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

/** The spec lives at the repo root so all three clients can find it; this resolves it from src or dist. */
export function openapiPath(): string {
  const candidates = [
    join(__dirname, '../../../../docs/openapi.yaml'), // apps/api/{src,dist}/docs -> repo root
    join(process.cwd(), 'docs/openapi.yaml'),
    join(process.cwd(), '../../docs/openapi.yaml'),
  ];
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`docs/openapi.yaml not found (looked in: ${candidates.join(', ')})`);
  return found;
}

export const openapiYaml = (): string => readFileSync(openapiPath(), 'utf8');
export const openapiDoc = (): Record<string, any> => parse(openapiYaml());
