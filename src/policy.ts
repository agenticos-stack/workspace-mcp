import type { WorkspaceMcpCadenceSearch } from "./contracts.js";

export type WorkspaceMcpExtraToolSpec = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type WorkspaceMcpScopeError = {
  ok: false;
  code: "insufficient_scope";
  message: string;
};

export type PendingApprovalUrlInfo = {
  actionId: string;
  approvalUrl: string;
};

/**
 * Host-injectable policy decoupling MCP protocol handling from deployment-specific
 * verb catalogs, app permission rules, and wiki filing conventions.
 */
export type WorkspaceMcpPolicy = {
  isMutatingAppOperation(operation: string): boolean;
  checkAppOperationScopes(
    app: string,
    operation: string,
    scopes: readonly string[],
  ): WorkspaceMcpScopeError | null;
  extraDeliveryTools: readonly WorkspaceMcpExtraToolSpec[];
  withheldCliVerbs: ReadonlySet<string>;
  isCliVerbReadOnly(verb: string): boolean;
  normalizeCliArguments(
    verb: string,
    args: Record<string, unknown> | undefined,
  ): Record<string, unknown> | undefined;
  searchCliVerbs(input: WorkspaceMcpCadenceSearch, scopes: readonly string[]): Record<string, unknown>;
  extractPendingApprovalUrl(data: unknown): PendingApprovalUrlInfo | null;
  wikiFilingGuidance: string;
};

export const DEFAULT_WIKI_FILING_GUIDANCE =
  "Use canonical wiki paths without a `/wiki` URL prefix (shared notes under `global/`, project records under `projects/<key>/`). Only modify records using authorized workflows.";

const GENERIC_MUTATING_OP_RE =
  /(?:^|\.)(?:create|update|delete|archive|merge|reverse|void|post|post_batch|import|stage|draft|send|reply|close|lock|batch)$/i;

const GENERIC_READ_ONLY_VERB_RE = /(?:^|_)(?:list|ls|show|get|read|search|status|doctor)$/i;

function stagedActionIdOf(record: Record<string, unknown>): string | null {
  if (
    record.staged === true &&
    typeof record.actionId === "string" &&
    record.actionId.length > 0
  ) {
    return record.actionId;
  }
  if (
    typeof record.action_id === "string" &&
    record.action_id.length > 0 &&
    (record.outcome === "pending" || record.status === "pending" || record.staged === true)
  ) {
    return record.action_id;
  }
  if (
    typeof record.staged_action_id === "string" &&
    record.staged_action_id.length > 0 &&
    (record.mode === "staged" ||
      record.outcome === "pending" ||
      record.state === "pending_approval")
  ) {
    return record.staged_action_id;
  }
  return null;
}

export function defaultExtractPendingApprovalUrl(data: unknown): PendingApprovalUrlInfo | null {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (record.approval_state !== "pending_owner_approval") return null;
  if (typeof record.approval_url !== "string" || !record.approval_url.startsWith("https://")) {
    return null;
  }
  const actionId = stagedActionIdOf(record);
  if (actionId === null) return null;
  return { actionId, approvalUrl: record.approval_url };
}

export const DEFAULT_WORKSPACE_MCP_POLICY: WorkspaceMcpPolicy = {
  isMutatingAppOperation(operation: string): boolean {
    return GENERIC_MUTATING_OP_RE.test(operation);
  },
  checkAppOperationScopes(): WorkspaceMcpScopeError | null {
    return null;
  },
  extraDeliveryTools: [],
  withheldCliVerbs: new Set(),
  isCliVerbReadOnly(verb: string): boolean {
    return GENERIC_READ_ONLY_VERB_RE.test(verb);
  },
  normalizeCliArguments(
    _verb: string,
    args: Record<string, unknown> | undefined,
  ): Record<string, unknown> | undefined {
    return args;
  },
  searchCliVerbs(input: WorkspaceMcpCadenceSearch): Record<string, unknown> {
    return {
      query: input.query ?? null,
      verb: input.verb ?? null,
      verbs: [],
    };
  },
  extractPendingApprovalUrl: defaultExtractPendingApprovalUrl,
  wikiFilingGuidance: DEFAULT_WIKI_FILING_GUIDANCE,
};
