export type Profile = 'new' | 'converge';

export type Verdict =
  | { readonly kind: 'Pass' }
  | { readonly kind: 'Fail'; readonly findings: readonly Finding[] }
  | { readonly kind: 'Inconclusive'; readonly reason: string }
  | { readonly kind: 'ToolFailure'; readonly error: string };

export type Severity = 'error' | 'warning';

export interface Finding {
  readonly ruleId: string;
  readonly severity: Severity;
  readonly message: string;
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly fingerprint: string;
  readonly baseline: boolean;
}

export interface BaselineEntry {
  readonly fingerprint: string;
  readonly rationale: string;
  readonly reviewedBy: string;
  readonly reviewedAt: string;
}

export interface EscapeHatchPolicy {
  readonly assertions: 'forbid' | 'allow-with-receipt';
  readonly nonNullAssertions: 'forbid' | 'allow-with-receipt';
  readonly directives: 'forbid' | 'allow-with-receipt';
}

export interface Policy {
  readonly schemaVersion: 'ts-assay-policy/0.1' | 'ts-assay-policy/0.2';
  readonly profile: Profile;
  readonly domainGlobs: readonly string[];
  readonly boundaryGlobs: readonly string[];
  readonly excludedGlobs: readonly string[];
  readonly generatedGlobs: readonly string[];
  readonly requiredCommands: readonly import('./commands.js').Declaration[];
  readonly escapeHatches: EscapeHatchPolicy;
  readonly discriminantFields: readonly string[];
  readonly transportTypeNames: readonly string[];
  readonly baseline: readonly BaselineEntry[];
}

export interface ScopeEvidence {
  readonly scannedPaths: readonly string[];
  readonly domainPaths: readonly string[];
  readonly boundaryPaths: readonly string[];
  readonly excludedPaths: readonly string[];
  readonly unloadedPaths: readonly string[];
  readonly unmatchedGlobs: readonly string[];
  readonly complete: boolean;
}

export interface ConfigFileEvidence {
  readonly path: string;
  readonly digest: string | null;
}

export interface ProjectConfigEvidence {
  readonly chain: readonly ConfigFileEvidence[];
  readonly effectiveCompilerOptionsDigest: string | null;
  readonly complete: boolean;
}

export type SourceDisposition =
  | 'analyzed'
  | 'unloaded'
  | 'excluded'
  | 'generated'
  | 'symlink'
  | 'unsupported';

export interface SourceFileEvidence {
  readonly path: string;
  readonly digest: string | null;
  readonly byteLength: number | null;
  readonly disposition: SourceDisposition;
}

export interface PolicyIdentityEvidence {
  readonly path: string;
  readonly raw: string;
  readonly rawDigest: string;
  readonly normalized: Policy;
  readonly normalizedDigest: string;
}

export interface LockFileEvidence {
  readonly path: string;
  readonly kind: 'package-lock' | 'npm-shrinkwrap' | 'pnpm-lock';
  readonly digest: string;
}

export interface ProjectReferenceEvidence {
  readonly path: string;
  readonly configPath: string;
  readonly digest: string | null;
  readonly status: 'resolved' | 'missing';
}

export interface WorkspaceEvidence {
  readonly kind: 'single-project' | 'npm' | 'yarn' | 'pnpm';
  readonly path: string | null;
  readonly digest: string | null;
  readonly supported: boolean;
}

export interface ProjectIdentityEvidence {
  readonly references: readonly ProjectReferenceEvidence[];
  readonly effectiveCompilerOptions: Readonly<Record<string, unknown>> | null;
  readonly workspace: WorkspaceEvidence;
}

export interface IdentityEvidence {
  readonly schemaVersion: 'ts-assay-identity/0.1';
  readonly sources: readonly SourceFileEvidence[];
  readonly sourceDigest: string;
  readonly policy: PolicyIdentityEvidence;
  readonly locks: readonly LockFileEvidence[];
  readonly primaryLock: string | null;
  readonly project: ProjectIdentityEvidence;
  readonly gaps: readonly string[];
  readonly complete: boolean;
  readonly digest: string;
}

export interface CommandEvidence {
  readonly command: string;
  readonly status: 'passed' | 'failed' | 'not-run' | 'tool-failure' | 'incomplete';
  readonly execution?: import('./command-evidence.js').Execution;
  readonly exitCode: number | null;
  readonly outputDigest: string | null;
}

export interface AnalysisResult {
  readonly findings: readonly Finding[];
  readonly scope: ScopeEvidence;
  readonly projectConfig: ProjectConfigEvidence;
  readonly projectIdentity: ProjectIdentityEvidence;
  readonly legacyCompilerOptionsDigest: string | null;
  readonly analysisLimitations: readonly string[];
  readonly toolFailures: readonly string[];
}

export interface DecisionInputs {
  readonly analysisCancelled?: true;
  readonly expectedCommands: readonly string[];
  readonly inputsFresh: boolean;
  readonly toolFailures: readonly string[];
}

export interface Receipt {
  readonly schemaVersion: 'ts-assay-receipt/0.3' | 'ts-assay-receipt/0.4';
  readonly identity: IdentityEvidence | null;
  readonly decisionInputs: DecisionInputs;
  readonly mode: 'scan' | 'verify';
  readonly generatedAt: string;
  readonly candidate: {
    readonly revision: string | null;
    readonly sourceContentDigest: string | null;
  };
  readonly policy: { readonly profile: Profile | null; readonly digest: string | null };
  readonly ruleCatalogDigest: string;
  readonly packageLockDigest: string | null;
  readonly toolchain: {
    readonly node: string;
    readonly packageManager: string;
    readonly typescript: string;
    readonly cli: string;
  };
  readonly projectConfig: ProjectConfigEvidence;
  readonly scope: ScopeEvidence;
  readonly findings: readonly Finding[];
  readonly findingsDigest: string;
  readonly requiredCommands: readonly CommandEvidence[];
  readonly verdict: Verdict;
  readonly authoritative: boolean;
  readonly authorityLimitations: readonly string[];
  readonly artifacts: { readonly sarifDigest: string | null };
}

export interface LegacyReceipt
  extends Omit<Receipt, 'schemaVersion' | 'decisionInputs' | 'projectConfig' | 'identity'> {
  readonly schemaVersion: 'ts-assay-receipt/0.1';
  readonly projectConfig?: ProjectConfigEvidence;
}

export interface Version2Receipt extends Omit<Receipt, 'schemaVersion' | 'identity'> {
  readonly schemaVersion: 'ts-assay-receipt/0.2';
}

export type RecordedReceipt = Receipt | Version2Receipt | LegacyReceipt;

export interface Rule {
  readonly id: string;
  readonly title: string;
  readonly severity: Severity;
  readonly rationale: string;
  readonly observation: string;
}
