import { canonicalJson } from './canonical.js';
import { readReceipt } from './receipt.js';
import type { LegacyReceipt } from './model.js';
export interface LegacyProjectionInputs {
  readonly sourceContentDigest: string | null;
  readonly policyDigest: string | null;
  readonly effectiveCompilerOptionsDigest: string | null;
}

export const legacyReceipt = (
  input: unknown,
  sarifDigest: string,
  inputs?: LegacyProjectionInputs
): LegacyReceipt => {
  const receipt = readReceipt(canonicalJson(input));
  if (receipt.schemaVersion !== 'ts-assay-receipt/0.3')
    throw new Error('Only v0.3 receipts can be projected to v0.1');
  const { decisionInputs, identity, ...fields } = receipt;
  void decisionInputs;
  if (identity?.locks.some((lock) => lock.kind === 'pnpm-lock'))
    throw new Error('A v0.1 receipt cannot represent pnpm lock identity.');
  const projection = inputs ?? {
    sourceContentDigest: receipt.candidate.sourceContentDigest,
    policyDigest: receipt.policy.digest,
    effectiveCompilerOptionsDigest: receipt.projectConfig.effectiveCompilerOptionsDigest
  };
  return {
    ...fields,
    candidate: { ...fields.candidate, sourceContentDigest: projection.sourceContentDigest },
    policy: { ...fields.policy, digest: projection.policyDigest },
    projectConfig: {
      ...fields.projectConfig,
      effectiveCompilerOptionsDigest: projection.effectiveCompilerOptionsDigest
    },
    schemaVersion: 'ts-assay-receipt/0.1',
    artifacts: { sarifDigest }
  };
};
