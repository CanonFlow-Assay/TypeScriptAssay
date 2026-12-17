import type { Finding, IdentityEvidence } from './model.js';
import { rules } from './catalog.js';
import { producerVersion } from './version.js';

export interface SarifEvidence {
  readonly identity: IdentityEvidence | null;
  readonly evidenceGaps: readonly string[];
}

export const toSarif = (
  root: string,
  findings: readonly Finding[],
  version = producerVersion,
  evidence?: SarifEvidence
): Record<string, unknown> => ({
  $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
  version: '2.1.0',
  runs: [
    {
      tool: {
        driver: {
          name: 'TypeScriptAssay',
          version,
          informationUri: 'https://github.com/CanonFlow-Assay/TypeScriptAssay',
          rules: rules
            .slice()
            .sort((left, right) => left.id.localeCompare(right.id))
            .map((rule) => ({
              id: rule.id,
              shortDescription: { text: rule.title },
              fullDescription: { text: rule.observation },
              defaultConfiguration: { level: rule.severity === 'error' ? 'error' : 'warning' }
            }))
        }
      },
      results: findings.map((finding) => ({
        ruleId: finding.ruleId,
        level: finding.severity,
        message: { text: finding.message },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: normalizedUri(root, finding.path) },
              region: { startLine: finding.line, startColumn: finding.column }
            }
          }
        ],
        partialFingerprints: { 'ts-assay/v0.1': finding.fingerprint },
        properties: { baseline: finding.baseline }
      })),
      ...(evidence === undefined
        ? {}
        : {
            properties: {
              identitySchemaVersion: evidence.identity?.schemaVersion ?? null,
              identityComplete: evidence.identity?.complete ?? false,
              sourceDispositions:
                evidence.identity?.sources.map((source) => ({
                  path: source.path,
                  digest: source.digest,
                  disposition: source.disposition
                })) ?? [],
              evidenceGaps: evidence.evidenceGaps
            }
          })
    }
  ]
});

const normalizedUri = (_root: string, path: string): string => path.replaceAll('\\', '/');
