import {
  WORKSPACE_MCP_BODY_BYTES_MAX,
  WORKSPACE_MCP_SCOPES,
  workspaceMcpSupportCreateSchema,
  workspaceMcpSupportStatusSchema,
  type SupportCreate,
  workspaceMcpAppCallSchema,
  workspaceMcpAppDescribeSchema,
  workspaceMcpAppSkillSchema,
  workspaceMcpPendingActionsSchema,
  workspaceMcpProjectListSchema,
  workspaceMcpIssueListSchema,
  workspaceMcpIssueReadSchema,
  workspaceMcpWikiSearchSchema,
  workspaceMcpWikiReadSchema,
  workspaceMcpWorkWaitSchema,
  workspaceMcpAgentPairSchema,
  workspaceMcpAgentEnrollSchema,
  workspaceMcpCadenceSearchSchema,
  workspaceMcpCliSchema,
  workspaceMcpConnectedReadSchema,
  workspaceMcpConnectedStageSchema,
  workspaceMcpConnectedToolsListSchema,
  workspaceMcpConnectionStatusSchema,
  workspaceMcpDispatchSpecialistSchema,
  workspaceMcpWikiCliSchema,
  workspaceMcpConfirmActionCodeSchema,
  workspaceMcpRequestApprovalCodeSchema,
  workspaceMcpTeamRosterSchema,
  workspaceMcpHandoffMessageSchema,
  workspaceMcpCheckInboxSchema,
  workspaceMcpTempChannelSchema,
  workspaceMcpTempChannelWaitSchema,
  type WorkspaceMcpAppCall,
  type WorkspaceMcpAppDescribe,
  type WorkspaceMcpAppSkill,
  type WorkspaceMcpAppSkillsCatalog,
  type WorkspaceMcpConfirmActionCode,
  type WorkspaceMcpConfirmActionForm,
  type WorkspaceMcpPendingActions,
  type WorkspaceMcpProjectList,
  type WorkspaceMcpIssueList,
  type WorkspaceMcpIssueRead,
  type WorkspaceMcpRequestApprovalCode,
  type WorkspaceMcpWikiSearch,
  type WorkspaceMcpWikiRead,
  type WorkspaceMcpWorkWait,
  type WorkspaceMcpAgentPair,
  type WorkspaceMcpAgentEnroll,
  type WorkspaceMcpCli,
  type WorkspaceMcpConnectedRead,
  type WorkspaceMcpConnectedStage,
  type WorkspaceMcpConnectedToolsList,
  type WorkspaceMcpConnectionStatus,
  type WorkspaceMcpWikiCli,
  type WorkspaceMcpTempChannel,
  type WorkspaceMcpTempChannelWait,
  type WorkspaceMcpWorkspaceSkills,
  type WorkspaceMcpTeamRoster,
  type WorkspaceMcpHandoffMessage,
  type WorkspaceMcpCheckInbox,
} from "./contracts.js";
import {
  CLIENT_CAPABILITIES_META_KEY,
  createMcpHandler,
  createRequestStateCodec,
  inputRequired,
  inputResponse,
  McpServer,
  fromJsonSchema,
  requireScopes,
  type AuthInfo,
  type RegisteredTool,
  type RequestStateCodec,
  type ScopeChallengeHandler,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/server/validators/cf-worker";
import { canonicalJson, sha256Hex } from "./crypto.js";
import { DEFAULT_WORKSPACE_MCP_POLICY, type WorkspaceMcpPolicy } from "./policy.js";
import { createWorkspaceSkillsExtension } from "./skills.js";

export type WorkspaceMcpRegisteredToolMeta = {
  name: string;
  effect: "read" | "write";
  requiredScope?: string;
  available?: boolean;
};

export function buildWorkspaceMcpTopLevelAccess(
  tools: readonly WorkspaceMcpRegisteredToolMeta[],
  scopes: readonly string[],
  partialLocks: readonly WorkspaceMcpPartialLock[],
) {
  return tools.map((entry) => {
    const available =
      entry.available !== undefined
        ? entry.available
        : entry.requiredScope
          ? scopes.includes(entry.requiredScope)
          : true;
    const lockedOperations = partialLocks
      .filter((lock) => lock.tool === entry.name)
      .map((lock) => ({
        operation: lock.operation,
        scope: lock.scope,
        reason: "missing_scope" as const,
      }));
    return {
      name: entry.name,
      effect: entry.effect,
      available,
      ...(entry.requiredScope ? { required_scope: entry.requiredScope } : {}),
      ...(available ? {} : { reason: "missing_scope" as const }),
      ...(lockedOperations.length > 0 ? { locked_operations: lockedOperations } : {}),
    };
  });
}

/** Domain refusals are safe to return to the connected client; thrown errors are not. */
export type WorkspaceMcpOutcome =
  | { ok: true; data: Record<string, unknown> }
  | {
      ok: false;
      code: string;
      message: string;
      reason?: string;
      remediation?: string;
      latest_closed?: string;
      earliest_open_month?: string;
      retry_after_seconds?: number;
    };

export const SUPPORT_CREATE_DESCRIPTION =
  "File a support case separate from project issues. Before calling, show the user the subject, impact and description, and obtain their explicit confirmation. Use a unique request_id UUID and retry an uncertain result only with the same request_id and identical details.";

export const SUPPORT_STATUS_DESCRIPTION =
  "Check an existing support case using the SUP- case ID returned by support_create. Only cases filed by the connected member are accessible.";

/**
 * Operations are bound to the verified user, OAuth client, and workspace.
 * None accepts an actor, role, or workspace chosen by the tool caller.
 */
export type WorkspaceMcpOperations = {
  connectionStatus(input?: WorkspaceMcpConnectionStatus): Promise<WorkspaceMcpOutcome>;
  describeApps(input: WorkspaceMcpAppDescribe): Promise<WorkspaceMcpOutcome>;
  readSkill(input: WorkspaceMcpAppSkill): Promise<WorkspaceMcpOutcome>;
  callApp(input: WorkspaceMcpAppCall): Promise<WorkspaceMcpOutcome>;
  listPendingActions(input: WorkspaceMcpPendingActions): Promise<WorkspaceMcpOutcome>;
  listProjects(input: WorkspaceMcpProjectList): Promise<WorkspaceMcpOutcome>;
  listIssues(input: WorkspaceMcpIssueList): Promise<WorkspaceMcpOutcome>;
  readIssue(input: WorkspaceMcpIssueRead): Promise<WorkspaceMcpOutcome>;
  createSupport(input: SupportCreate): Promise<WorkspaceMcpOutcome>;
  supportStatus(input: { id: string }): Promise<WorkspaceMcpOutcome>;
  waitForWork(input: WorkspaceMcpWorkWait): Promise<WorkspaceMcpOutcome>;
  searchWiki(input: WorkspaceMcpWikiSearch): Promise<WorkspaceMcpOutcome>;
  readWiki(input: WorkspaceMcpWikiRead): Promise<WorkspaceMcpOutcome>;
  pairAgent(input: WorkspaceMcpAgentPair): Promise<WorkspaceMcpOutcome>;
  enrollAgent(input: WorkspaceMcpAgentEnroll): Promise<WorkspaceMcpOutcome>;
  callCli(input: WorkspaceMcpCli): Promise<WorkspaceMcpOutcome>;
  callWiki(input: WorkspaceMcpWikiCli): Promise<WorkspaceMcpOutcome>;
  tempChannel(input: WorkspaceMcpTempChannel): Promise<WorkspaceMcpOutcome>;
  tempChannelWait(input: WorkspaceMcpTempChannelWait): Promise<WorkspaceMcpOutcome>;
  requestApprovalCode?(input: WorkspaceMcpRequestApprovalCode): Promise<WorkspaceMcpOutcome>;
  confirmApprovalCode?(input: WorkspaceMcpConfirmActionCode): Promise<WorkspaceMcpOutcome>;
  confirmActionForm?(input: WorkspaceMcpConfirmActionForm): Promise<WorkspaceMcpOutcome>;
  listWorkspaceSkills?(input: WorkspaceMcpWorkspaceSkills): Promise<WorkspaceMcpOutcome>;
  listAppSkills?(input: WorkspaceMcpAppSkillsCatalog): Promise<WorkspaceMcpOutcome>;
  teamRoster?(input: WorkspaceMcpTeamRoster): Promise<WorkspaceMcpOutcome>;
  handoffMessage?(input: WorkspaceMcpHandoffMessage): Promise<WorkspaceMcpOutcome>;
  checkInbox?(input: WorkspaceMcpCheckInbox): Promise<WorkspaceMcpOutcome>;
};

export async function workspaceMcpDeliveryToolsForRequest(
  request: Request,
  scopes: readonly string[],
  operations: WorkspaceMcpOperations,
  policy: WorkspaceMcpPolicy = DEFAULT_WORKSPACE_MCP_POLICY,
): Promise<boolean> {
  if (policy.extraDeliveryTools.length === 0) return false;
  if (!scopes.includes(WORKSPACE_MCP_SCOPES.cadenceUse)) return false;
  if (request.method !== "POST" || !request.body) return false;
  const mediaType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") return false;
  const declaredSize = Number(request.headers.get("content-length"));
  if (declaredSize > WORKSPACE_MCP_BODY_BYTES_MAX) return false;

  const reader = request.clone().body!.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  let directCall = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > WORKSPACE_MCP_BODY_BYTES_MAX) return false;
      text += decoder.decode(chunk.value, { stream: true });
    }
    const payload: unknown = JSON.parse(text + decoder.decode());
    const requests: unknown[] = Array.isArray(payload) ? payload : [payload];
    let discover = false;
    for (const message of requests) {
      if (
        !message ||
        typeof message !== "object" ||
        !("jsonrpc" in message) ||
        message.jsonrpc !== "2.0" ||
        !("id" in message) ||
        !("method" in message)
      ) {
        continue;
      }
      if (message.method === "tools/list") {
        discover = true;
        break;
      }
      if (message.method !== "tools/call" || !("params" in message)) continue;
      const params = message.params;
      if (!params || typeof params !== "object" || !("name" in params)) continue;
      if (params.name === "connection_status" || params.name === "search") {
        discover = true;
        break;
      }
      directCall ||= policy.extraDeliveryTools.some((spec) => spec.name === params.name);
    }
    if (!discover) return directCall;
  } catch {
    return false;
  } finally {
    void reader.cancel().catch(() => {});
  }

  try {
    const result = await operations.callCli({
      verb: "platform_call",
      arguments: { operation: "endpoint_delivery_status" },
    });
    return result.ok && result.data.available === true;
  } catch {
    return false;
  }
}

export type WorkspaceMcpPartialLock = {
  tool: string;
  scope: string;
  operation: string;
};

export const WORKSPACE_MCP_PARTIAL_LOCKS: readonly WorkspaceMcpPartialLock[] = [
  { tool: "cadence_wiki", scope: WORKSPACE_MCP_SCOPES.wikiWrite, operation: "write" },
  { tool: "app_call", scope: WORKSPACE_MCP_SCOPES.appsOwnerRead, operation: "owner_read" },
  { tool: "app_call", scope: WORKSPACE_MCP_SCOPES.appsStage, operation: "stage" },
  { tool: "app_call", scope: WORKSPACE_MCP_SCOPES.whatsappRead, operation: "whatsapp" },
  { tool: "app_call", scope: WORKSPACE_MCP_SCOPES.whatsappStage, operation: "whatsapp.stage" },
  { tool: "app_call", scope: WORKSPACE_MCP_SCOPES.whatsappManage, operation: "whatsapp.manage" },
];

export function workspaceMcpPartialLocks(scopes: readonly string[]): WorkspaceMcpPartialLock[] {
  return WORKSPACE_MCP_PARTIAL_LOCKS.filter((lock) => !scopes.includes(lock.scope));
}

export async function executeWorkspaceMcpCli(
  operations: Pick<WorkspaceMcpOperations, "callCli">,
  input: WorkspaceMcpCli,
  policy: WorkspaceMcpPolicy = DEFAULT_WORKSPACE_MCP_POLICY,
): Promise<WorkspaceMcpOutcome> {
  if (policy.withheldCliVerbs.has(input.verb)) {
    return {
      ok: false,
      code: "human_owner_required",
      message:
        "This decision belongs to a live human workspace owner and is not available through MCP.",
    };
  }
  const args = policy.normalizeCliArguments(input.verb, input.arguments);
  return operations.callCli({
    verb: input.verb,
    ...(args === undefined ? {} : { arguments: args }),
  });
}

export async function executeWorkspaceMcpWikiCli(
  authInfo: AuthInfo,
  operations: Pick<WorkspaceMcpOperations, "callWiki">,
  input: WorkspaceMcpWikiCli,
): Promise<WorkspaceMcpOutcome> {
  if (input.action === "write" && !authInfo.scopes.includes(WORKSPACE_MCP_SCOPES.wikiWrite)) {
    return {
      ok: false,
      code: "insufficient_scope",
      message: "Editing shared wiki text requires separate wiki.write consent.",
    };
  }
  return operations.callWiki(input);
}

export function executeWorkspaceMcpConnectedToolsList(
  operations: Pick<WorkspaceMcpOperations, "callCli">,
  input: WorkspaceMcpConnectedToolsList,
): Promise<WorkspaceMcpOutcome> {
  return operations.callCli({
    verb: "platform_call",
    arguments: {
      operation: "connected_tools",
      ...(input.q === undefined ? {} : { q: input.q }),
    },
  });
}

export async function executeWorkspaceMcpConnectedRead(
  operations: Pick<WorkspaceMcpOperations, "callCli">,
  input: WorkspaceMcpConnectedRead,
): Promise<WorkspaceMcpOutcome> {
  const key =
    input.request_id ??
    `mcpcr_${(
      await sha256Hex(
        canonicalJson({
          tool: input.tool,
          connection_id: input.connection_id,
          input: input.input,
        }),
      )
    ).slice(0, 32)}`;
  return operations.callCli({
    verb: "platform_call",
    arguments: {
      operation: "connected_read",
      tool: input.tool,
      connectionId: input.connection_id,
      body: input.input,
      key,
    },
  });
}

export function executeWorkspaceMcpConnectedStage(
  operations: Pick<WorkspaceMcpOperations, "callCli">,
  input: WorkspaceMcpConnectedStage,
): Promise<WorkspaceMcpOutcome> {
  return operations.callCli({
    verb: "platform_call",
    arguments: {
      operation: "connected_effect",
      tool: input.tool,
      connectionId: input.connection_id,
      body: input.input,
      key: input.idempotency_key,
    },
  });
}

export function isMutatingAppOperation(
  operation: string,
  policy: WorkspaceMcpPolicy = DEFAULT_WORKSPACE_MCP_POLICY,
): boolean {
  return policy.isMutatingAppOperation(operation);
}

export async function executeWorkspaceMcpAppCall(
  authInfo: AuthInfo,
  operations: Pick<WorkspaceMcpOperations, "callApp">,
  input: WorkspaceMcpAppCall,
  policy: WorkspaceMcpPolicy = DEFAULT_WORKSPACE_MCP_POLICY,
): Promise<WorkspaceMcpOutcome> {
  const appScopeError = policy.checkAppOperationScopes(input.app, input.operation, authInfo.scopes);
  if (appScopeError) return appScopeError;

  const mutating = policy.isMutatingAppOperation(input.operation);
  if (mutating) {
    if (!authInfo.scopes.includes(WORKSPACE_MCP_SCOPES.appsStage)) {
      return {
        ok: false,
        code: "insufficient_scope",
        message: "Staging an app write requires the apps.stage scope.",
      };
    }
    if (!input.idempotency_key) {
      return {
        ok: false,
        code: "validation_failed",
        message:
          "idempotency_key is required when staging a write operation so retries never duplicate pending actions.",
      };
    }
  }
  return operations.callApp(input);
}

export type WorkspaceMcpToolContext = {
  mcpReq?: {
    method?: string;
    envelope?: {
      [CLIENT_CAPABILITIES_META_KEY]?: {
        elicitation?: {
          form?: unknown;
          url?: unknown;
        };
      };
    };
    inputResponses?: Record<string, unknown>;
    requestState?: <T = unknown>() => T | undefined;
  };
};

export type AppCallFormConfirmState = {
  v: 1;
  kind: "app_call_form_confirm";
  action_id: string;
  app: string;
  operation: string;
  args_digest: string;
};

async function appCallArgsDigest(input: WorkspaceMcpAppCall): Promise<string> {
  return sha256Hex(
    canonicalJson({
      idempotency_key: input.idempotency_key ?? "",
      args: input.args ?? {},
    }),
  );
}

const APP_CALL_FORM_CONFIRM_TTL_SECONDS = 300;
const REQUEST_STATE_KEY_DOMAIN = "workspace-mcp.form-confirm.request-state.v1\0";

export async function createWorkspaceMcpRequestStateCodec(
  secret: string | undefined,
  authInfo: AuthInfo,
): Promise<RequestStateCodec<AppCallFormConfirmState> | null> {
  const trimmed = secret?.trim() ?? "";
  if (trimmed.length === 0) return null;
  const keyDigest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(REQUEST_STATE_KEY_DOMAIN + trimmed),
  );
  return createRequestStateCodec<AppCallFormConfirmState>({
    key: new Uint8Array(keyDigest),
    ttlSeconds: APP_CALL_FORM_CONFIRM_TTL_SECONDS,
    bind: (ctx) => {
      const boundAuth = ctx.http?.authInfo ?? authInfo;
      const extra = (boundAuth.extra ?? {}) as Record<string, unknown>;
      return [
        ctx.mcpReq?.method ?? "tools/call",
        String(extra.workspaceId ?? ""),
        String(extra.subjectId ?? ""),
        String(extra.grantId ?? ""),
        String(extra.role ?? ""),
        boundAuth.clientId ?? "",
      ].join("\0");
    },
  });
}

export async function executeWorkspaceMcpAppCallWithElicitation(
  authInfo: AuthInfo,
  operations: Pick<WorkspaceMcpOperations, "callApp" | "confirmActionForm">,
  input: WorkspaceMcpAppCall,
  ctx?: WorkspaceMcpToolContext,
  requestStateCodec: RequestStateCodec<AppCallFormConfirmState> | null = null,
  policy: WorkspaceMcpPolicy = DEFAULT_WORKSPACE_MCP_POLICY,
) {
  const supportsFormElicitation =
    ctx?.mcpReq?.envelope?.[CLIENT_CAPABILITIES_META_KEY]?.elicitation?.form !== undefined;
  const inputResponses = ctx?.mcpReq?.inputResponses;
  const isFormConfirmRound =
    inputResponses !== undefined &&
    (Object.hasOwn(inputResponses, "confirm_action") ||
      ctx?.mcpReq?.requestState?.() !== undefined);

  if (isFormConfirmRound) {
    if (!requestStateCodec) {
      return workspaceMcpToolResult(
        () =>
          Promise.resolve({
            ok: false,
            code: "invalid_request_state",
            message: "In-chat form confirmation is unavailable for this connection.",
          }),
        false,
        false,
        undefined,
        policy,
      );
    }
    const state = ctx?.mcpReq?.requestState?.<AppCallFormConfirmState>();
    const expectedArgsDigest = await appCallArgsDigest(input);
    if (
      !state ||
      typeof state !== "object" ||
      state.v !== 1 ||
      state.kind !== "app_call_form_confirm" ||
      typeof state.action_id !== "string" ||
      state.action_id.length === 0 ||
      state.app !== input.app ||
      state.operation !== input.operation ||
      typeof state.args_digest !== "string" ||
      state.args_digest !== expectedArgsDigest
    ) {
      return workspaceMcpToolResult(
        () =>
          Promise.resolve({
            ok: false,
            code: "invalid_request_state",
            message: "A valid confirmation state from the staged action is required.",
          }),
        false,
        false,
        undefined,
        policy,
      );
    }

    const view = inputResponse(ctx?.mcpReq?.inputResponses, "confirm_action");
    if (view.kind === "elicit" && (view.action === "decline" || view.action === "cancel")) {
      const data = {
        ok: true,
        cancelled: true,
        action_id: state.action_id,
        status: "pending",
        note: "Confirmation dismissed; action remains pending.",
      };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(data) }],
        structuredContent: data,
      };
    }
    if (view.kind !== "elicit" || view.action !== "accept" || !view.content) {
      return workspaceMcpToolResult(
        () =>
          Promise.resolve({
            ok: false,
            code: "validation_failed",
            message: "A valid confirmation decision (approve or deny) is required.",
          }),
        false,
        false,
        undefined,
        policy,
      );
    }
    const content = view.content as Record<string, unknown>;
    const decision =
      content.decision === "deny"
        ? "deny"
        : content.decision === "approve" || content.decision === undefined
          ? "approve"
          : null;
    if (decision === null) {
      return workspaceMcpToolResult(
        () =>
          Promise.resolve({
            ok: false,
            code: "validation_failed",
            message: "Decision must be 'approve' or 'deny'.",
          }),
        false,
        false,
        undefined,
        policy,
      );
    }
    const reason =
      typeof content.reason === "string" && content.reason.trim().length > 0
        ? content.reason.trim().slice(0, 500)
        : undefined;
    if (!operations.confirmActionForm) {
      return workspaceMcpToolResult(
        () =>
          Promise.resolve({
            ok: false,
            code: "capability_unavailable",
            message: "In-chat form confirmation is unavailable on this workspace connection.",
            reason: "internal",
          }),
        false,
        false,
        undefined,
        policy,
      );
    }
    return workspaceMcpToolResult(
      () =>
        operations.confirmActionForm!({
          action_id: state.action_id,
          decision,
          ...(reason === undefined ? {} : { reason }),
        }),
      true,
      false,
      undefined,
      policy,
    );
  }

  let outcome: WorkspaceMcpOutcome;
  try {
    outcome = await executeWorkspaceMcpAppCall(authInfo, operations, input, policy);
  } catch {
    return workspaceMcpToolResult(
      () => Promise.reject(new Error("app_call_failed")),
      policy.isMutatingAppOperation(input.operation),
      false,
      ctx,
      policy,
    );
  }

  if (outcome.ok) {
    const data = outcome.data;
    const actionId = typeof data.actionId === "string" ? data.actionId : "";
    if (
      data.staged === true &&
      data.status === "pending" &&
      actionId.length > 0 &&
      data.mcp_form_confirm_eligible === true &&
      supportsFormElicitation &&
      requestStateCodec !== null &&
      typeof operations.confirmActionForm === "function"
    ) {
      const summary =
        typeof data.action_summary === "string" && data.action_summary.trim().length > 0
          ? data.action_summary.trim()
          : `${input.app}: ${input.operation}`;
      const argsDigest = await appCallArgsDigest(input);
      const requestState = await requestStateCodec.mint(
        {
          v: 1,
          kind: "app_call_form_confirm",
          action_id: actionId,
          app: input.app,
          operation: input.operation,
          args_digest: argsDigest,
        },
        ctx as ServerContext,
      );
      return inputRequired({
        requestState,
        inputRequests: {
          confirm_action: inputRequired.elicit({
            message: `Confirm workspace mutation **${summary}** (\`${input.app}.${input.operation}\`, action \`${actionId}\`).\n\nApproving applies it immediately in Home (\`verified_by: mcp_form_elicitation\`).`,
            requestedSchema: {
              type: "object",
              properties: {
                decision: {
                  type: "string",
                  title: "Decision",
                  description: "Approve to apply this write now, or deny to reject it.",
                  enum: ["approve", "deny"],
                  default: "approve",
                },
              },
              required: ["decision"],
            },
          }),
        },
      });
    }
  }

  return workspaceMcpToolResult(
    () => Promise.resolve(outcome),
    policy.isMutatingAppOperation(input.operation),
    false,
    ctx,
    policy,
  );
}

export async function executeWorkspaceMcpConfirmActionCode(
  operations: Pick<WorkspaceMcpOperations, "confirmApprovalCode">,
  input: WorkspaceMcpConfirmActionCode,
): Promise<WorkspaceMcpOutcome> {
  if (!operations.confirmApprovalCode) {
    return {
      ok: false,
      code: "capability_unavailable",
      message: "Action OTP confirmation is unavailable on this workspace connection.",
      reason: "internal",
    };
  }
  return operations.confirmApprovalCode(input);
}

export async function executeWorkspaceMcpTeamRoster(
  operations: Pick<WorkspaceMcpOperations, "teamRoster">,
  input: WorkspaceMcpTeamRoster,
): Promise<WorkspaceMcpOutcome> {
  if (!operations.teamRoster) {
    return {
      ok: false,
      code: "capability_unavailable",
      message: "Team roster lookup is unavailable on this workspace connection.",
      reason: "internal",
    };
  }
  return operations.teamRoster(input);
}

export async function executeWorkspaceMcpHandoffMessage(
  operations: Pick<WorkspaceMcpOperations, "handoffMessage">,
  input: WorkspaceMcpHandoffMessage,
): Promise<WorkspaceMcpOutcome> {
  if (!operations.handoffMessage) {
    return {
      ok: false,
      code: "capability_unavailable",
      message: "Teammate handoff messaging is unavailable on this workspace connection.",
      reason: "internal",
    };
  }
  return operations.handoffMessage(input);
}

export async function executeWorkspaceMcpCheckInbox(
  operations: Pick<WorkspaceMcpOperations, "checkInbox">,
  input: WorkspaceMcpCheckInbox,
): Promise<WorkspaceMcpOutcome> {
  if (!operations.checkInbox) {
    return {
      ok: false,
      code: "capability_unavailable",
      message: "Inbox inspection is unavailable on this workspace connection.",
      reason: "internal",
    };
  }
  return operations.checkInbox(input);
}

export async function executeWorkspaceMcpRequestApprovalCode(
  operations: Pick<WorkspaceMcpOperations, "requestApprovalCode" | "confirmApprovalCode">,
  input: WorkspaceMcpRequestApprovalCode,
  ctx?: WorkspaceMcpToolContext,
  policy: WorkspaceMcpPolicy = DEFAULT_WORKSPACE_MCP_POLICY,
) {
  const supportsFormElicitation =
    ctx?.mcpReq?.envelope?.[CLIENT_CAPABILITIES_META_KEY]?.elicitation?.form !== undefined;
  const isRetryRound = ctx?.mcpReq?.inputResponses !== undefined;

  if (isRetryRound) {
    const view = inputResponse(ctx?.mcpReq?.inputResponses, "approval_code");
    if (view.kind === "elicit" && (view.action === "decline" || view.action === "cancel")) {
      const data = {
        ok: true,
        cancelled: true,
        action_id: input.action_id,
        status: "pending",
        note: "Approval code prompt dismissed; action remains pending.",
      };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(data) }],
        structuredContent: data,
      };
    }
    if (view.kind !== "elicit" || view.action !== "accept" || !view.content) {
      return workspaceMcpToolResult(
        () =>
          Promise.resolve({
            ok: false,
            code: "validation_failed",
            message: "A 6-digit approval code from the owner email is required.",
          }),
        false,
        false,
        undefined,
        policy,
      );
    }
    const content = view.content as Record<string, unknown>;
    const code = typeof content.code === "string" ? content.code.trim() : "";
    const decision =
      content.decision === "deny"
        ? "deny"
        : content.decision === "approve" || content.decision === undefined
          ? "approve"
          : null;
    if (!/^[0-9]{6}$/.test(code) || decision === null) {
      return workspaceMcpToolResult(
        () =>
          Promise.resolve({
            ok: false,
            code: "validation_failed",
            message: "A 6-digit approval code and valid decision are required.",
          }),
        false,
        false,
        undefined,
        policy,
      );
    }
    return workspaceMcpToolResult(
      () =>
        executeWorkspaceMcpConfirmActionCode(operations, {
          action_id: input.action_id,
          code,
          decision,
        }),
      true,
      false,
      undefined,
      policy,
    );
  }

  if (!operations.requestApprovalCode) {
    return workspaceMcpToolResult(
      () =>
        Promise.resolve({
          ok: false,
          code: "capability_unavailable",
          message: "Action approval code requests are unavailable on this workspace connection.",
          reason: "internal",
        }),
      false,
      false,
      undefined,
      policy,
    );
  }

  const outcome = await operations.requestApprovalCode(input);
  if (outcome.ok && supportsFormElicitation) {
    const emailHint =
      typeof outcome.data.email_hint === "string" && outcome.data.email_hint.length > 0
        ? outcome.data.email_hint
        : "the workspace owner";
    return inputRequired({
      inputRequests: {
        approval_code: inputRequired.elicit({
          message: `Enter the 6-digit approval code emailed to ${emailHint} for action ${input.action_id}.`,
          requestedSchema: {
            type: "object",
            properties: {
              code: {
                type: "string",
                title: "Approval code",
                description: "Single-use 6-digit code from email",
                minLength: 6,
                maxLength: 6,
              },
              decision: {
                type: "string",
                title: "Decision",
                enum: ["approve", "deny"],
                default: "approve",
              },
            },
            required: ["code"],
          },
        }),
      },
    });
  }
  return workspaceMcpToolResult(() => Promise.resolve(outcome), false, false, undefined, policy);
}

export async function workspaceMcpToolResult(
  operation: () => Promise<WorkspaceMcpOutcome>,
  uncertainOnFailure = false,
  cliWrite = false,
  ctx?: WorkspaceMcpToolContext,
  policy: WorkspaceMcpPolicy = DEFAULT_WORKSPACE_MCP_POLICY,
) {
  try {
    const outcome = await operation();
    if (outcome.ok) {
      const pending = policy.extractPendingApprovalUrl(outcome.data);
      const supportsUrlElicitation =
        ctx?.mcpReq?.envelope?.[CLIENT_CAPABILITIES_META_KEY]?.elicitation?.url !== undefined;
      const isRetryRound = ctx?.mcpReq?.inputResponses !== undefined;
      if (pending !== null && supportsUrlElicitation && !isRetryRound) {
        return inputRequired({
          inputRequests: {
            owner_approval: inputRequired.elicitUrl({
              url: pending.approvalUrl,
              message:
                "Owner approval is required in Home before this action can run. Open the approval link to review and decide, then return here to continue.",
            }),
          },
        });
      }
      return {
        content: [{ type: "text" as const, text: JSON.stringify(outcome.data) }],
        structuredContent: outcome.data,
      };
    }
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            code: outcome.code,
            message: outcome.message,
            ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
            ...(outcome.remediation === undefined ? {} : { remediation: outcome.remediation }),
            ...(outcome.latest_closed === undefined
              ? {}
              : { latest_closed: outcome.latest_closed }),
            ...(outcome.earliest_open_month === undefined
              ? {}
              : { earliest_open_month: outcome.earliest_open_month }),
            ...(outcome.retry_after_seconds === undefined
              ? {}
              : { retry_after_seconds: outcome.retry_after_seconds }),
          }),
        },
      ],
    };
  } catch {
    const error = uncertainOnFailure
      ? {
          code: "outcome_unknown",
          message: cliWrite
            ? "The Cadence action outcome is unknown. Check current state before retrying."
            : "The write staging outcome is unknown. Check board_pending_actions or retry with the same idempotency_key.",
        }
      : {
          code: "capability_unavailable",
          message: "The requested information is unavailable.",
          reason: "internal",
        };
    return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(error) }] };
  }
}

export type CreateWorkspaceMcpServerOptions = {
  requestStateCodec?: RequestStateCodec<AppCallFormConfirmState> | null | undefined;
  policy?: WorkspaceMcpPolicy | undefined;
  deliveryAvailable?: boolean | undefined;
  enforceScopeChallenges?: boolean | undefined;
  version?: string | undefined;
};

/**
 * Construct a configured `McpServer` instance usable across both Streamable
 * HTTP Workers and local `stdio` transports.
 */
export function createWorkspaceMcpServer(
  authInfo: AuthInfo,
  operations: WorkspaceMcpOperations,
  options?: CreateWorkspaceMcpServerOptions,
): McpServer {
  const policy = options?.policy ?? DEFAULT_WORKSPACE_MCP_POLICY;
  const deliveryAvailable = options?.deliveryAvailable === true;
  const requestStateCodec = options?.requestStateCodec ?? null;
  const enforceScopeChallenges = options?.enforceScopeChallenges !== false;

  const toolResult = (
    operation: () => Promise<WorkspaceMcpOutcome>,
    uncertainOnFailure = false,
    cliWrite = false,
    ctx?: WorkspaceMcpToolContext,
  ) => workspaceMcpToolResult(operation, uncertainOnFailure, cliWrite, ctx, policy);

  const server = new McpServer(
    { name: "agenticos-workspace", version: options?.version ?? "1.0.0" },
    {
      jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
      ...(requestStateCodec ? { requestState: { verify: requestStateCodec.verify } } : {}),
    },
  );
  createWorkspaceSkillsExtension(authInfo, operations, {
    mode: "standard",
    wikiFilingGuidance: policy.wikiFilingGuidance,
  }).attach(server);

  const scopeOf = new WeakMap<ScopeChallengeHandler, string>();
  const needs = (scope: string): ScopeChallengeHandler | undefined => {
    const challenge = requireScopes(scope);
    scopeOf.set(challenge, scope);
    return enforceScopeChallenges ? challenge : undefined;
  };
  const needsLabel = (
    scope: string,
  ): { challenge: ScopeChallengeHandler | undefined; scope: string } => {
    return { challenge: needs(scope), scope };
  };

  const locked: Array<{ tool: string; scope: string; operation?: string }> = [];
  const registeredTools: WorkspaceMcpRegisteredToolMeta[] = [];
  const registerTool = server.registerTool.bind(server) as (...args: unknown[]) => RegisteredTool;

  type RegisterConfig = {
    description?: string;
    inputSchema?: unknown;
    scopeChallenge?: ScopeChallengeHandler | undefined;
    requiredScopeName?: string | undefined;
    annotations?: {
      readOnlyHint?: boolean;
      destructiveHint?: boolean;
      idempotentHint?: boolean;
    };
  };

  const register = (
    name: string,
    config: RegisterConfig,
    callback: (input: never, ctx: WorkspaceMcpToolContext) => unknown,
  ) => {
    const { requiredScopeName, scopeChallenge, ...restConfig } = config;
    const resolvedScope =
      requiredScopeName ?? (scopeChallenge ? scopeOf.get(scopeChallenge) : undefined);
    const nextConfig = {
      ...restConfig,
      ...(scopeChallenge !== undefined ? { scopeChallenge } : {}),
    };
    const tool = registerTool(name, nextConfig, callback);
    if (resolvedScope && !authInfo.scopes.includes(resolvedScope)) {
      locked.push({ tool: name, scope: resolvedScope });
    }
    registeredTools.push({
      name,
      effect: config.annotations?.readOnlyHint === true ? "read" : "write",
      ...(resolvedScope ? { requiredScope: resolvedScope } : {}),
    });
    return tool;
  };

  for (const spec of policy.extraDeliveryTools) {
    if (!deliveryAvailable) continue;
    const s = needsLabel(WORKSPACE_MCP_SCOPES.cadenceUse);
    register(
      spec.name,
      {
        description: spec.description,
        inputSchema: fromJsonSchema<Record<string, unknown>>(spec.inputSchema),
        scopeChallenge: s.challenge,
        requiredScopeName: s.scope,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input: Record<string, unknown>) =>
        toolResult(() =>
          operations.callCli({
            verb: "platform_call",
            arguments: { operation: "call", tool: spec.name, body: input },
          }),
        ),
    );
  }

  const partialLocks = workspaceMcpPartialLocks(authInfo.scopes);

  register(
    "connection_status",
    {
      description:
        "Inspect the workspace connection, acting role, granted OAuth scopes, tool_access, and locked_tools. Call this first.",
      inputSchema: workspaceMcpConnectionStatusSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpConnectionStatus) =>
      toolResult(async () => {
        const outcome = await operations.connectionStatus(input);
        return outcome.ok
          ? {
              ok: true,
              data: {
                ...outcome.data,
                tool_mode: "standard",
                locked_tools: [...locked, ...partialLocks],
                tool_access: {
                  mode: "standard",
                  top_level_tools: buildWorkspaceMcpTopLevelAccess(
                    registeredTools,
                    authInfo.scopes,
                    partialLocks,
                  ),
                },
              },
            }
          : outcome;
      }),
  );

  register(
    "cadence_search",
    {
      description:
        "Search hosted Cadence CLI verbs by keywords or verb name to inspect parameter schemas and scope requirements before calling cadence_cli.",
      inputSchema: workspaceMcpCadenceSearchSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    (input: Parameters<WorkspaceMcpPolicy["searchCliVerbs"]>[0]) => {
      const data = policy.searchCliVerbs(input, authInfo.scopes);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(data) }],
        structuredContent: data,
      };
    },
  );

  register(
    "agent_pair",
    {
      description:
        "Start or check a pairing challenge to act as an enrolled hosted workspace agent rather than the default personal assistant.",
      inputSchema: workspaceMcpAgentPairSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input: WorkspaceMcpAgentPair) => toolResult(() => operations.pairAgent(input)),
  );

  register(
    "agent_enroll",
    {
      description:
        "Request workspace owner approval to enroll this OAuth connection as an agent profile (returns an approval_url for the owner).",
      inputSchema: workspaceMcpAgentEnrollSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpAgentEnroll) => toolResult(() => operations.enrollAgent(input)),
  );

  const cliScope = needsLabel(WORKSPACE_MCP_SCOPES.cadenceUse);
  const appsReadScope = needsLabel(WORKSPACE_MCP_SCOPES.appsRead);
  const appsStageScope = needsLabel(WORKSPACE_MCP_SCOPES.appsStage);
  const workReadScope = needsLabel(WORKSPACE_MCP_SCOPES.workRead);
  const workWriteScope = needsLabel(WORKSPACE_MCP_SCOPES.workWrite);
  const wikiReadScope = needsLabel(WORKSPACE_MCP_SCOPES.wikiRead);

  register(
    "support_create",
    {
      description: SUPPORT_CREATE_DESCRIPTION,
      inputSchema: workspaceMcpSupportCreateSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (input: SupportCreate) => toolResult(() => operations.createSupport(input)),
  );

  register(
    "support_status",
    {
      description: SUPPORT_STATUS_DESCRIPTION,
      inputSchema: workspaceMcpSupportStatusSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: { id: string }) => toolResult(() => operations.supportStatus(input)),
  );

  register(
    "cadence_cli",
    {
      description:
        "Execute an authorized hosted Cadence CLI verb (discover schemas with cadence_search first).",
      inputSchema: workspaceMcpCliSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (input: WorkspaceMcpCli, ctx: WorkspaceMcpToolContext) =>
      toolResult(
        () => executeWorkspaceMcpCli(operations, input, policy),
        !policy.isCliVerbReadOnly(input.verb),
        true,
        ctx,
      ),
  );

  register(
    "cadence_wiki",
    {
      description:
        "Enumerate, read, or write shared workspace wiki text (writes require separate wiki.write scope and matching if_rev).",
      inputSchema: workspaceMcpWikiCliSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (input: WorkspaceMcpWikiCli) =>
      toolResult(
        () => executeWorkspaceMcpWikiCli(authInfo, operations, input),
        input.action === "write",
        true,
      ),
  );

  register(
    "connected_tools_list",
    {
      description:
        "List qualified connected-account tools (Gmail, LinkedIn, Ads, etc.) and usable connection_ids.",
      inputSchema: workspaceMcpConnectedToolsListSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpConnectedToolsList) =>
      toolResult(() => executeWorkspaceMcpConnectedToolsList(operations, input), false, true),
  );

  register(
    "connected_read",
    {
      description:
        "Run a qualified read-only query against a connected external account (`tool`, `connection_id`, `input`).",
      inputSchema: workspaceMcpConnectedReadSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpConnectedRead) =>
      toolResult(() => executeWorkspaceMcpConnectedRead(operations, input), false, true),
  );

  register(
    "board_dispatch_specialist",
    {
      description:
        "Stage an issue assignment to an active hosted specialist profile for owner approval in Home.",
      inputSchema: workspaceMcpDispatchSpecialistSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (input: Record<string, unknown>, ctx: WorkspaceMcpToolContext) =>
      toolResult(
        () =>
          operations.callCli({
            verb: "platform_call",
            arguments: { operation: "dispatch_specialist", body: input },
          }),
        true,
        true,
        ctx,
      ),
  );

  register(
    "connected_stage",
    {
      description:
        "Stage a draft/send operation on a connected external account into the owner approval queue.",
      inputSchema: workspaceMcpConnectedStageSchema,
      scopeChallenge: cliScope.challenge,
      requiredScopeName: cliScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpConnectedStage, ctx: WorkspaceMcpToolContext) =>
      toolResult(() => executeWorkspaceMcpConnectedStage(operations, input), true, true, ctx),
  );

  register(
    "app_describe",
    {
      description:
        "List installed workspace apps or inspect a specific app's operations, schemas, and bundled skills.",
      inputSchema: workspaceMcpAppDescribeSchema,
      scopeChallenge: appsReadScope.challenge,
      requiredScopeName: appsReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpAppDescribe) => toolResult(() => operations.describeApps(input)),
  );

  register(
    "app_skill",
    {
      description: "Read a bundled inert SKILL.md and reference files shipped by an installed app.",
      inputSchema: workspaceMcpAppSkillSchema,
      scopeChallenge: appsReadScope.challenge,
      requiredScopeName: appsReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpAppSkill) => toolResult(() => operations.readSkill(input)),
  );

  register(
    "app_call",
    {
      description:
        "Call a declared operation on an installed workspace app. Writes require apps.stage plus idempotency_key and pause for human approval when required.",
      inputSchema: workspaceMcpAppCallSchema,
      scopeChallenge: appsReadScope.challenge,
      requiredScopeName: appsReadScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpAppCall, ctx: WorkspaceMcpToolContext) =>
      executeWorkspaceMcpAppCallWithElicitation(
        authInfo,
        operations,
        input,
        ctx,
        requestStateCodec,
        policy,
      ),
  );

  register(
    "board_pending_actions",
    {
      description:
        "List or bounded long-poll staged actions in the owner's Home approval queue (`pending`, `approved`, or `denied`).",
      inputSchema: workspaceMcpPendingActionsSchema,
      scopeChallenge: appsReadScope.challenge,
      requiredScopeName: appsReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpPendingActions) =>
      toolResult(() => operations.listPendingActions(input)),
  );

  register(
    "board_request_approval_code",
    {
      description:
        "Send a single-use 6-digit approval code to the workspace owner's email for in-chat OTP confirmation.",
      inputSchema: workspaceMcpRequestApprovalCodeSchema,
      scopeChallenge: appsStageScope.challenge,
      requiredScopeName: appsStageScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input: WorkspaceMcpRequestApprovalCode, ctx: WorkspaceMcpToolContext) =>
      executeWorkspaceMcpRequestApprovalCode(operations, input, ctx, policy),
  );

  register(
    "board_confirm_action_code",
    {
      description:
        "Verify the owner's 6-digit email OTP code to approve or deny a staged action directly in chat.",
      inputSchema: workspaceMcpConfirmActionCodeSchema,
      scopeChallenge: appsStageScope.challenge,
      requiredScopeName: appsStageScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input: WorkspaceMcpConfirmActionCode) =>
      toolResult(() => executeWorkspaceMcpConfirmActionCode(operations, input), true),
  );

  register(
    "board_list_projects",
    {
      description: "List workspace projects visible to this connected agent.",
      inputSchema: workspaceMcpProjectListSchema,
      scopeChallenge: workReadScope.challenge,
      requiredScopeName: workReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpProjectList) => toolResult(() => operations.listProjects(input)),
  );

  register(
    "board_list_issues",
    {
      description: "List visible workspace issues with optional project, status, and cursor filters.",
      inputSchema: workspaceMcpIssueListSchema,
      scopeChallenge: workReadScope.challenge,
      requiredScopeName: workReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpIssueList) => toolResult(() => operations.listIssues(input)),
  );

  register(
    "board_read_issue",
    {
      description: "Read one visible issue by ID including body, comments, and revision.",
      inputSchema: workspaceMcpIssueReadSchema,
      scopeChallenge: workReadScope.challenge,
      requiredScopeName: workReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpIssueRead) => toolResult(() => operations.readIssue(input)),
  );

  register(
    "work_wait",
    {
      description:
        "For enrolled profile-bound agents: wait up to timeout_ms (max 10s) for newly assigned ticket events.",
      inputSchema: workspaceMcpWorkWaitSchema,
      scopeChallenge: workReadScope.challenge,
      requiredScopeName: workReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpWorkWait) => toolResult(() => operations.waitForWork(input)),
  );

  register(
    "workspace_team_roster",
    {
      description: "List workspace agent profiles for teammate discovery and structured handoffs.",
      inputSchema: workspaceMcpTeamRosterSchema,
      scopeChallenge: workReadScope.challenge,
      requiredScopeName: workReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpTeamRoster) =>
      toolResult(() => executeWorkspaceMcpTeamRoster(operations, input)),
  );

  register(
    "workspace_handoff_message",
    {
      description:
        "Send a @guard-isolated handoff message to an active workspace agent profile (requires work.write).",
      inputSchema: workspaceMcpHandoffMessageSchema,
      scopeChallenge: workWriteScope.challenge,
      requiredScopeName: workWriteScope.scope,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpHandoffMessage) =>
      toolResult(() => executeWorkspaceMcpHandoffMessage(operations, input), true),
  );

  register(
    "workspace_check_inbox",
    {
      description:
        "Poll teammate handoff messages and pending Home approval_url items incrementally via cursor.",
      inputSchema: workspaceMcpCheckInboxSchema,
      scopeChallenge: workReadScope.challenge,
      requiredScopeName: workReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpCheckInbox) =>
      toolResult(() => executeWorkspaceMcpCheckInbox(operations, input)),
  );

  register(
    "wiki_search",
    {
      description: "Search shared workspace SOPs and wiki pages by keyword.",
      inputSchema: workspaceMcpWikiSearchSchema,
      scopeChallenge: wikiReadScope.challenge,
      requiredScopeName: wikiReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpWikiSearch) => toolResult(() => operations.searchWiki(input)),
  );

  register(
    "wiki_read",
    {
      description: "Read a shared wiki page by canonical path and cite its revision.",
      inputSchema: workspaceMcpWikiReadSchema,
      scopeChallenge: wikiReadScope.challenge,
      requiredScopeName: wikiReadScope.scope,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpWikiRead) => toolResult(() => operations.readWiki(input)),
  );

  register(
    "temp_channel",
    {
      description:
        "Create, post to, triage, or close an ephemeral user-initiated agent-to-agent channel.",
      inputSchema: workspaceMcpTempChannelSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input: WorkspaceMcpTempChannel) => toolResult(() => operations.tempChannel(input)),
  );

  register(
    "temp_channel_wait",
    {
      description: "Read or long-poll messages on an ephemeral temp channel using its capability token.",
      inputSchema: workspaceMcpTempChannelWaitSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (input: WorkspaceMcpTempChannelWait) => toolResult(() => operations.tempChannelWait(input)),
  );

  return server;
}

/**
 * Serve one authenticated Streamable HTTP MCP request.
 */
export async function handleWorkspaceMcp(
  request: Request,
  authInfo: AuthInfo,
  operations: WorkspaceMcpOperations,
  options?: { requestStateSecret?: string | undefined; policy?: WorkspaceMcpPolicy | undefined },
): Promise<Response> {
  const policy = options?.policy ?? DEFAULT_WORKSPACE_MCP_POLICY;
  const deliveryAvailable = await workspaceMcpDeliveryToolsForRequest(
    request,
    authInfo.scopes,
    operations,
    policy,
  );
  const requestStateCodec = await createWorkspaceMcpRequestStateCodec(
    options?.requestStateSecret,
    authInfo,
  );
  const handler = createMcpHandler(
    () =>
      createWorkspaceMcpServer(authInfo, operations, {
        requestStateCodec,
        policy,
        deliveryAvailable,
        enforceScopeChallenges: true,
      }),
    { legacy: "stateless", maxRequestBodySize: WORKSPACE_MCP_BODY_BYTES_MAX },
  );
  try {
    return await handler.fetch(request, { authInfo });
  } finally {
    await handler.close();
  }
}
