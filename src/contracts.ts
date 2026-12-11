import { z } from "zod";

/** Accommodates up to 10 MiB uploads after base64 encoding. */
export const WORKSPACE_MCP_BODY_BYTES_MAX = 15 * 1024 * 1024;
export const WORKSPACE_MCP_WORK_WAIT_TIMEOUT_MS_DEFAULT = 10_000;
export const WORKSPACE_MCP_ACTION_WAIT_TIMEOUT_MS_MAX = 10_000;

export const WORKSPACE_MCP_SCOPES = {
  appsRead: "apps.read",
  appsOwnerRead: "apps.owner_read",
  appsStage: "apps.stage",
  whatsappRead: "whatsapp.read",
  whatsappStage: "whatsapp.stage",
  whatsappManage: "whatsapp.manage",
  workRead: "work.read",
  workWrite: "work.write",
  wikiRead: "wiki.read",
  wikiWrite: "wiki.write",
  cadenceUse: "cadence.use",
} as const;

const appName = () => z.string().min(1).max(64);
const skillName = () => z.string().min(1).max(64);
const operationName = () => z.string().min(1).max(64);
const safeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const connectedRequestKeySchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);

export const workspaceMcpAppDescribeSchema = z.strictObject({
  app: appName().optional(),
});

export const workspaceMcpAppSkillSchema = z.strictObject({
  app: appName(),
  skill: skillName(),
});

export const workspaceMcpWorkspaceSkillsSchema = z.strictObject({
  name: skillName().optional(),
});

export const workspaceMcpAppSkillsCatalogSchema = z.strictObject({
  app: appName().optional(),
  skill: skillName().optional(),
});

export const workspaceMcpAppCallSchema = z.strictObject({
  app: appName().describe("Installed app slug returned by app_describe."),
  operation: operationName().describe("Operation name from the installed app's operation list."),
  args: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("JSON arguments matching the operation's input schema from app_describe."),
  reason: z.string().min(1).max(500).optional().describe("Why the action is requested."),
  idempotency_key: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe("Required for staging. Reuse the same key for an identical retry."),
});

export const workspaceMcpPendingActionsSchema = z.strictObject({
  id: z.string().min(1).max(64).optional(),
  status: z.enum(["pending", "approved", "denied"]).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  wait_ms: z
    .number()
    .int()
    .min(0)
    .max(WORKSPACE_MCP_ACTION_WAIT_TIMEOUT_MS_MAX)
    .optional()
    .describe(
      "Optional bounded long-poll (up to 10000 ms) when querying a specific action id while still pending.",
    ),
});

export const workspaceMcpProjectListSchema = z.strictObject({});

export const workspaceMcpIssueListSchema = z.strictObject({
  project: z.string().min(1).max(32).optional(),
  status: z.array(z.string().min(1).max(80)).max(32).optional(),
  open: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  after: z.string().min(1).max(200).optional(),
});

export const workspaceMcpIssueReadSchema = z.strictObject({
  id: z.string().min(1).max(200),
});

export const workspaceMcpWorkWaitSchema = z.strictObject({
  after: z.string().min(1).max(200).optional(),
  timeout_ms: z.number().int().min(0).max(WORKSPACE_MCP_WORK_WAIT_TIMEOUT_MS_DEFAULT).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const workspaceMcpWikiSearchSchema = z.strictObject({
  q: z.string().min(1).max(256),
  path: z.string().max(200).optional(),
});

export const workspaceMcpWikiReadSchema = z.strictObject({
  path: z.string().min(1).max(200),
  offset: z.number().int().min(0).optional(),
  bytes: z.number().int().min(0).max(40_000).optional(),
  rev: z.string().min(1).max(128).optional(),
});

export const workspaceMcpAgentPairSchema = z.strictObject({
  action: z.enum(["start", "status"]),
});

export const workspaceMcpAgentEnrollSchema = z.strictObject({
  action: z.enum(["start", "status"]),
  profile_id: safeIdSchema
    .optional()
    .describe("Suggested existing profile for start; the workspace owner makes the final choice."),
});

export const workspaceMcpCliSchema = z.strictObject({
  verb: z.string().min(1).max(80).describe("Hosted command name returned by cadence_search."),
  arguments: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Verb-specific JSON object matching arguments_schema from cadence_search."),
});

export const workspaceMcpWikiCliSchema = z.strictObject({
  action: z.enum(["enumerate", "read", "profile_context", "job_status", "write"]),
  arguments: z.record(z.string(), z.unknown()).describe("JSON fields for the selected wiki action."),
});

export const workspaceMcpConnectionStatusSchema = z.strictObject({
  live_probe: z
    .boolean()
    .optional()
    .describe("Check tenant reachability; omitted means no probe."),
});

export const workspaceMcpCadenceSearchSchema = z.strictObject({
  query: z.string().min(1).max(200).optional(),
  verb: z.string().min(1).max(80).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const workspaceMcpConnectedToolsListSchema = z.strictObject({
  q: z.string().trim().min(1).max(100).optional(),
});

export const workspaceMcpConnectedReadSchema = z.strictObject({
  tool: z.string().min(1).max(128),
  connection_id: safeIdSchema,
  input: z.record(z.string(), z.unknown()).default({}),
  request_id: connectedRequestKeySchema.optional(),
});

export const workspaceMcpConnectedStageSchema = z.strictObject({
  tool: z.string().min(1).max(128).describe("Qualified tool name from connected_tools_list."),
  connection_id: safeIdSchema.describe(
    "ID of the target external account connection from connected_tools_list.",
  ),
  input: z
    .record(z.string(), z.unknown())
    .describe("JSON input matching the selected connected tool's schema."),
  idempotency_key: connectedRequestKeySchema.describe(
    "Unique key for this staging request. Reuse it for an identical retry.",
  ),
});

export const workspaceMcpDispatchSpecialistSchema = z.strictObject({
  ticket_id: z.string().min(1).max(64),
  profile_id: z.string().regex(/^ap_[A-Za-z0-9-]{8,64}$/),
  if_rev: z.string().min(1).max(128).optional(),
  request_id: connectedRequestKeySchema.optional(),
});

export const workspaceMcpSupportCreateSchema = z.strictObject({
  request_id: z.string().min(1).max(128),
  subject: z.string().min(1).max(200),
  description: z.string().min(1).max(4000),
  impact: z.enum(["low", "medium", "high"]).optional(),
});

export const workspaceMcpSupportStatusSchema = z.strictObject({
  id: z.string().min(1).max(64),
});

export const workspaceMcpRequestApprovalCodeSchema = z.strictObject({
  action_id: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .describe("Staged Home action id (32 lowercase hex chars) to verify via owner email OTP."),
});

export const workspaceMcpConfirmActionCodeSchema = z.strictObject({
  action_id: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .describe("Staged Home action id (32 lowercase hex chars) associated with the OTP."),
  challenge_id: z
    .string()
    .regex(/^ach_[0-9a-f-]{36}$/i)
    .optional()
    .describe("Optional challenge_id returned by board_request_approval_code."),
  code: z
    .string()
    .regex(/^[0-9]{6}$/)
    .describe("Single-use 6-digit verification code sent to the workspace owner's email."),
  decision: z
    .enum(["approve", "deny"])
    .optional()
    .describe("Decision to record for the staged action (defaults to approve)."),
  reason: z
    .string()
    .max(500)
    .optional()
    .describe("Optional denial note recorded when decision is deny."),
});

export const workspaceMcpConfirmActionFormSchema = z.strictObject({
  action_id: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .describe("Staged Home action id (32 lowercase hex chars) to confirm via MCP form."),
  decision: z
    .enum(["approve", "deny"])
    .optional()
    .describe("Decision to record for the staged action (defaults to approve)."),
  reason: z
    .string()
    .max(500)
    .optional()
    .describe("Optional denial note recorded when decision is deny."),
});

export const workspaceMcpTeamRosterSchema = z.strictObject({});

export const workspaceMcpHandoffMessageSchema = z.strictObject({
  to_profile_id: z.string().min(1).max(128),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(8000),
  ticket_id: z.string().min(1).max(64).optional(),
  idempotency_key: connectedRequestKeySchema.optional(),
});

export const workspaceMcpCheckInboxSchema = z.strictObject({
  after: z.string().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const workspaceMcpTempChannelSchema = z.strictObject({
  action: z.enum(["create", "post", "decide", "close"]),
  channel_id: safeIdSchema.optional(),
  host_token: z.string().min(1).max(256).optional(),
  peer_token: z.string().min(1).max(256).optional(),
  message: z.string().min(1).max(4000).optional(),
  message_id: safeIdSchema.optional(),
  decision: z.enum(["handled", "discarded", "needs_human"]).optional(),
});

export const workspaceMcpTempChannelWaitSchema = z.strictObject({
  channel_id: safeIdSchema,
  token: z.string().min(1).max(256),
  after: z.string().min(1).max(200).optional(),
  timeout_ms: z.number().int().min(0).max(25_000).optional(),
});

export type WorkspaceMcpAppDescribe = z.infer<typeof workspaceMcpAppDescribeSchema>;
export type WorkspaceMcpAppSkill = z.infer<typeof workspaceMcpAppSkillSchema>;
export type WorkspaceMcpWorkspaceSkills = z.infer<typeof workspaceMcpWorkspaceSkillsSchema>;
export type WorkspaceMcpAppSkillsCatalog = z.infer<typeof workspaceMcpAppSkillsCatalogSchema>;
export type WorkspaceMcpAppCall = z.infer<typeof workspaceMcpAppCallSchema>;
export type WorkspaceMcpPendingActions = z.infer<typeof workspaceMcpPendingActionsSchema>;
export type WorkspaceMcpProjectList = z.infer<typeof workspaceMcpProjectListSchema>;
export type WorkspaceMcpIssueList = z.infer<typeof workspaceMcpIssueListSchema>;
export type WorkspaceMcpIssueRead = z.infer<typeof workspaceMcpIssueReadSchema>;
export type WorkspaceMcpWorkWait = z.infer<typeof workspaceMcpWorkWaitSchema>;
export type WorkspaceMcpWikiSearch = z.infer<typeof workspaceMcpWikiSearchSchema>;
export type WorkspaceMcpWikiRead = z.infer<typeof workspaceMcpWikiReadSchema>;
export type WorkspaceMcpAgentPair = z.infer<typeof workspaceMcpAgentPairSchema>;
export type WorkspaceMcpAgentEnroll = z.infer<typeof workspaceMcpAgentEnrollSchema>;
export type WorkspaceMcpCli = z.infer<typeof workspaceMcpCliSchema>;
export type WorkspaceMcpWikiCli = z.infer<typeof workspaceMcpWikiCliSchema>;
export type WorkspaceMcpConnectionStatus = z.infer<typeof workspaceMcpConnectionStatusSchema>;
export type WorkspaceMcpCadenceSearch = z.infer<typeof workspaceMcpCadenceSearchSchema>;
export type WorkspaceMcpConnectedToolsList = z.infer<typeof workspaceMcpConnectedToolsListSchema>;
export type WorkspaceMcpConnectedRead = z.infer<typeof workspaceMcpConnectedReadSchema>;
export type WorkspaceMcpConnectedStage = z.infer<typeof workspaceMcpConnectedStageSchema>;
export type WorkspaceMcpDispatchSpecialist = z.infer<typeof workspaceMcpDispatchSpecialistSchema>;
export type SupportCreate = z.infer<typeof workspaceMcpSupportCreateSchema>;
export type WorkspaceMcpRequestApprovalCode = z.infer<typeof workspaceMcpRequestApprovalCodeSchema>;
export type WorkspaceMcpConfirmActionCode = z.infer<typeof workspaceMcpConfirmActionCodeSchema>;
export type WorkspaceMcpConfirmActionForm = z.infer<typeof workspaceMcpConfirmActionFormSchema>;
export type WorkspaceMcpTeamRoster = z.infer<typeof workspaceMcpTeamRosterSchema>;
export type WorkspaceMcpHandoffMessage = z.infer<typeof workspaceMcpHandoffMessageSchema>;
export type WorkspaceMcpCheckInbox = z.infer<typeof workspaceMcpCheckInboxSchema>;
export type WorkspaceMcpTempChannel = z.infer<typeof workspaceMcpTempChannelSchema>;
export type WorkspaceMcpTempChannelWait = z.infer<typeof workspaceMcpTempChannelWaitSchema>;
