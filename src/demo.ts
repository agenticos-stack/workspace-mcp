import type { AuthInfo } from "@modelcontextprotocol/server";
import { WORKSPACE_MCP_SCOPES } from "./contracts.js";
import type { WorkspaceMcpOperations, WorkspaceMcpOutcome } from "./server.js";

/**
 * Auth context and self-contained in-memory sandbox backing `--demo` mode so
 * reviewers and developers can exercise Workspace MCP tools over real stdio or
 * HTTP transports with zero account signup or backend dependencies.
 */
export const DEMO_AUTH_INFO: AuthInfo = {
  token: "demo-sandbox-token",
  clientId: "agenticos-demo-cli",
  scopes: [
    WORKSPACE_MCP_SCOPES.appsRead,
    WORKSPACE_MCP_SCOPES.appsStage,
    WORKSPACE_MCP_SCOPES.workRead,
    WORKSPACE_MCP_SCOPES.workWrite,
    WORKSPACE_MCP_SCOPES.wikiRead,
    WORKSPACE_MCP_SCOPES.wikiWrite,
    WORKSPACE_MCP_SCOPES.cadenceUse,
  ],
  extra: {
    workspaceId: "ws_demo_harbour_design",
    subjectId: "usr_demo_reviewer",
    grantId: "gr_demo_sandbox",
    role: "owner",
  },
};

type DemoAction = {
  id: string;
  app: string;
  operation: string;
  idempotency_key: string;
  status: "pending" | "approved" | "denied";
  reason?: string | undefined;
  args?: Record<string, unknown> | undefined;
  created_at: string;
};

const DEMO_PROJECTS = [
  {
    key: "DEMO",
    name: "Harbour Design & Fit-Out (Demo)",
    prefix: "DEMO",
    open_issues: 2,
  },
];

const DEMO_ISSUES = [
  {
    id: "DEMO-1",
    project: "DEMO",
    title: "Confirm Wan Chai office quotation options before Friday sign-off",
    status: "doing",
    priority: "P1",
    rev: "demo_rev_1",
    body: "Review Option A vs Option B timber acoustic panels using `global/COMPANY.md`.",
    comments: [
      {
        at: "2026-12-10T03:00:00Z",
        author: "@meeting-scribe",
        body: "Decision cited on transcript line 14: include 14-day validity clause on Option B.",
      },
    ],
    input_artifacts: [],
  },
  {
    id: "DEMO-2",
    project: "DEMO",
    title: "Follow up missing site measurement sign-off from contractor",
    status: "ready",
    priority: "P2",
    rev: "demo_rev_2",
    body: "Owner left blank in call transcript until confirmed at Home approval queue.",
    comments: [],
    input_artifacts: [],
  },
];

const DEMO_WIKI_PAGES = [
  {
    path: "global/COMPANY.md",
    rev: "wiki_demo_r4",
    title: "Company Terminology & Approval Policy",
    content: [
      "# Harbour Design HK — House Glossary (Demo)",
      "",
      "- **VO (Variation Order)**: Change request priced against the approved BOQ schedule.",
      "- **Retention**: 5% holdback released 90 days after practical completion.",
      "- **@guard Approval Rule**: Never send external WhatsApp quotes or publish final meeting minutes without owner sign-off.",
    ].join("\n"),
  },
];

const DEMO_MEETINGS = [
  {
    id: "mtg_demo_01",
    title: "Wan Chai Fit-Out Weekly Sync (Cantonese-English)",
    held_at: "2026-12-10T02:30:00Z",
    status: "reviewed",
    participants_text: "Kelvin, Cherry, @meeting-scribe",
    summary:
      "Reviewed timber panel pricing options and confirmed 14-day quote validity before client send.",
    decisions: [
      {
        text: "Include 14-day price validity on Option B.",
        citation_line: 14,
      },
    ],
    followups: [
      {
        task: "Verify acoustic certificate upload in Works",
        owner: null,
        due_at: null,
      },
    ],
    transcript:
      "[12] Kelvin: Option A stays within standard drywall scope.\n[14] Cherry: Keep Option B valid for 14 days so the landlord can approve.\n[19] Kelvin: Someone please check the acoustic certificate later this week.",
  },
];

export function createDemoWorkspaceMcpOperations(): WorkspaceMcpOperations {
  const stagedActions: DemoAction[] = [];
  const wikiStore = DEMO_WIKI_PAGES.map((page) => ({ ...page }));
  const meetingRecords = DEMO_MEETINGS.map((row) => ({ ...row }));
  let actionSeq = 1;

  return {
    async connectionStatus(): Promise<WorkspaceMcpOutcome> {
      return {
        ok: true,
        data: {
          mode: "demo_sandbox",
          workspace: {
            id: "ws_demo_harbour_design",
            slug: "demo-harbour-design",
            name: "Harbour Design HK (Local Demo Sandbox)",
          },
          role: "owner",
          scopes: [...DEMO_AUTH_INFO.scopes],
          placement_active: true,
          note: "Running local --demo sandbox. No account required; mutating operations return simulated staged approvals.",
        },
      };
    },

    async describeApps(input): Promise<WorkspaceMcpOutcome> {
      const apps = [
        {
          id: "meeting-minutes",
          name: "Meeting minutes",
          operations: ["records.list", "records.show", "records.create", "records.update"],
          skills: ["minutes-scribe"],
        },
      ];
      if (input.app && input.app !== "meeting-minutes") {
        return {
          ok: false,
          code: "not_found",
          message: `Demo sandbox includes only app 'meeting-minutes' (requested '${input.app}').`,
        };
      }
      return {
        ok: true,
        data: input.app ? { app: apps[0], default_table: "meetings" } : { apps },
      };
    },

    async readSkill(input): Promise<WorkspaceMcpOutcome> {
      if (input.app !== "meeting-minutes" || input.skill !== "minutes-scribe") {
        return {
          ok: false,
          code: "not_found",
          message: `Skill '${input.app}/${input.skill}' is not in the demo sandbox.`,
        };
      }
      return {
        ok: true,
        data: {
          app: "meeting-minutes",
          skill: "minutes-scribe",
          files: {
            "SKILL.md":
              "---\nname: minutes-scribe\ndescription: Summarize bilingual transcripts with line citations without guessing unstated owners.\n---\n\nKeep finalized decisions separate from proposals and always cite transcript line numbers.",
          },
        },
      };
    },

    async callApp(input): Promise<WorkspaceMcpOutcome> {
      if (input.app !== "meeting-minutes") {
        return {
          ok: false,
          code: "not_found",
          message: `Demo sandbox only seeds app 'meeting-minutes' (got '${input.app}').`,
        };
      }
      if (input.operation === "records.list") {
        return { ok: true, data: { app: input.app, records: meetingRecords } };
      }
      if (input.operation === "records.show") {
        return { ok: true, data: { app: input.app, record: meetingRecords[0] } };
      }
      if (input.operation === "records.create" || input.operation === "records.update") {
        const key = input.idempotency_key ?? "";
        const existing = stagedActions.find(
          (item) => item.idempotency_key === key && item.operation === input.operation,
        );
        if (existing) {
          return {
            ok: true,
            data: {
              staged: true,
              replayed: true,
              actionId: existing.id,
              status: existing.status,
              approval_state: "pending_owner_approval",
              approval_url: `https://agenticos.hk/demo/home?action=${encodeURIComponent(existing.id)}`,
              demo_notice: "Simulated Home approval queue item in --demo sandbox.",
            },
          };
        }
        const actionId = `act_demo_${String(actionSeq++).padStart(4, "0")}`;
        stagedActions.push({
          id: actionId,
          app: input.app,
          operation: input.operation,
          idempotency_key: key,
          status: "pending",
          reason: input.reason,
          args: input.args,
          created_at: new Date().toISOString(),
        });
        return {
          ok: true,
          data: {
            staged: true,
            actionId,
            status: "pending",
            approval_state: "pending_owner_approval",
            approval_url: `https://agenticos.hk/demo/home?action=${encodeURIComponent(actionId)}`,
            demo_notice: "Simulated Home approval queue item in --demo sandbox.",
          },
        };
      }
      return {
        ok: false,
        code: "unsupported_operation",
        message: `Operation '${input.operation}' is not supported in demo sandbox.`,
      };
    },

    async listPendingActions(input): Promise<WorkspaceMcpOutcome> {
      const items = stagedActions.filter((item) => {
        if (input.id && item.id !== input.id) return false;
        if (input.status && item.status !== input.status) return false;
        return true;
      });
      return {
        ok: true,
        data: { actions: items.slice(0, input.limit ?? 20) },
      };
    },

    async listProjects(): Promise<WorkspaceMcpOutcome> {
      return { ok: true, data: { projects: DEMO_PROJECTS } };
    },

    async listIssues(input): Promise<WorkspaceMcpOutcome> {
      const filtered = DEMO_ISSUES.filter((issue) => {
        if (input.project && issue.project !== input.project) return false;
        if (input.status && input.status.length > 0 && !input.status.includes(issue.status)) {
          return false;
        }
        return true;
      });
      return {
        ok: true,
        data: {
          issues: filtered.slice(0, input.limit ?? 50),
          next_cursor: null,
        },
      };
    },

    async readIssue(input): Promise<WorkspaceMcpOutcome> {
      const issue = DEMO_ISSUES.find((item) => item.id === input.id);
      if (!issue) {
        return { ok: false, code: "not_found", message: `Issue '${input.id}' not found in demo.` };
      }
      return { ok: true, data: { issue } };
    },

    async createSupport(): Promise<WorkspaceMcpOutcome> {
      return {
        ok: true,
        data: {
          id: "SUP-DEMO-001",
          status: "open",
          demo_notice: "Simulated support receipt in --demo sandbox.",
        },
      };
    },

    async supportStatus(input): Promise<WorkspaceMcpOutcome> {
      return { ok: true, data: { id: input.id, status: "open" } };
    },

    async waitForWork(): Promise<WorkspaceMcpOutcome> {
      return { ok: true, data: { events: [], cursor: "demo_cursor_1", more: false } };
    },

    async searchWiki(input): Promise<WorkspaceMcpOutcome> {
      const needle = input.q.trim().toLowerCase();
      const matches = wikiStore
        .filter(
          (page) =>
            (!input.path || page.path.startsWith(input.path)) &&
            (page.title.toLowerCase().includes(needle) ||
              page.content.toLowerCase().includes(needle) ||
              page.path.toLowerCase().includes(needle)),
        )
        .map((page) => ({ path: page.path, rev: page.rev, title: page.title }));
      return { ok: true, data: { results: matches } };
    },

    async readWiki(input): Promise<WorkspaceMcpOutcome> {
      const page = wikiStore.find((item) => item.path === input.path);
      if (!page) {
        return { ok: false, code: "not_found", message: `Wiki page '${input.path}' not found.` };
      }
      const offset = input.offset ?? 0;
      const limit = input.bytes ?? page.content.length;
      return {
        ok: true,
        data: {
          path: page.path,
          rev: page.rev,
          title: page.title,
          text: page.content.slice(offset, offset + limit),
        },
      };
    },

    async pairAgent(): Promise<WorkspaceMcpOutcome> {
      return {
        ok: false,
        code: "demo_mode_unsupported",
        message: "Agent pairing is only available against a live AgenticOS workspace.",
      };
    },

    async enrollAgent(): Promise<WorkspaceMcpOutcome> {
      return {
        ok: false,
        code: "demo_mode_unsupported",
        message: "Agent enrollment requires a live AgenticOS workspace.",
      };
    },

    async callCli(input): Promise<WorkspaceMcpOutcome> {
      return {
        ok: true,
        data: {
          verb: input.verb,
          demo_sandbox: true,
          note: "Executed against --demo sandbox; connect a live workspace via OAuth for workspace mutations.",
        },
      };
    },

    async callWiki(input): Promise<WorkspaceMcpOutcome> {
      if (input.action === "write") {
        return {
          ok: true,
          data: {
            path: input.arguments?.path ?? "global/DEMO.md",
            rev: "wiki_demo_r5",
            demo_sandbox: true,
          },
        };
      }
      return { ok: true, data: { pages: wikiStore.map((p) => p.path) } };
    },

    async tempChannel(): Promise<WorkspaceMcpOutcome> {
      return {
        ok: false,
        code: "demo_mode_unsupported",
        message: "Temp channels require a live AgenticOS workspace.",
      };
    },

    async tempChannelWait(): Promise<WorkspaceMcpOutcome> {
      return {
        ok: false,
        code: "demo_mode_unsupported",
        message: "Temp channels require a live AgenticOS workspace.",
      };
    },

    async listAppSkills(): Promise<WorkspaceMcpOutcome> {
      return {
        ok: true,
        data: {
          skills: [
            {
              app: "meeting-minutes",
              name: "minutes-scribe",
              description: "Summarize bilingual transcripts with line citations.",
              files: {
                "SKILL.md":
                  "---\nname: minutes-scribe\ndescription: Summarize bilingual transcripts with line citations.\n---\n\nSeparate decisions from proposals and cite transcript line numbers.",
              },
            },
          ],
        },
      };
    },
  };
}
