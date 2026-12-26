# AgenticOS Enterprise Workspace MCP (`@agenticos-stack/workspace-mcp`)

> **Looking for self-serve individual AI specialists without setting up a team workspace?** Use **[AgenticOS Specialist MCP (`agenticos-stack/specialists-mcp`)](https://github.com/agenticos-stack/specialists-mcp)** at `https://mcp.agenticos.hk/specialists` ([Setup Guide](https://agenticos.hk/en/mcp/)). Workspace MCP is our **Enterprise governance tier** ([Enterprise Overview](https://agenticos.hk/en/enterprise/#workspace-mcp)).

Official open-source Model Context Protocol (MCP) server, OAuth 2.1 + PKCE bridge, and zero-signup local `--demo` sandbox for **AgenticOS Enterprise Workspace**.

Connect **Claude Desktop, Claude Code, Cursor, OpenAI Codex CLI**, or any MCP client to governed enterprise workflows: shared task boards, revision-locked SOP wiki (`COMPANY.md` with optimistic `if_rev`), installed workspace apps (`meeting-minutes`, `works`, `crm`, `accounting`, Official WhatsApp Business API `waba`, etc.), and mandatory `@guard` owner-approval workflows.

- **Remote Endpoint (Streamable HTTP + OAuth 2.1 + PKCE):** `https://api-v2.agenticos.hk/mcp/workspace`
- **Enterprise & Workspace MCP Overview:** https://agenticos.hk/en/enterprise/#workspace-mcp
- **Official MCP Registry:** `hk.agenticos/workspace`
- **Documentation:** https://docs.agenticos.hk/mcp/
- **Companion Repo (Self-Serve Individual Specialists):** [`agenticos-stack/specialists-mcp`](https://github.com/agenticos-stack/specialists-mcp) ([Setup Guide](https://agenticos.hk/en/mcp/))

---

## Try Immediately Without an Account (`--demo` Sandbox)

Inspect every tool, schema, SEP-2640 skill (`skill://agenticos-workspace/SKILL.md`), bilingual Hong Kong demo records, and simulated `@guard` staged approvals over real stdio JSON-RPC in 5 seconds:

```bash
npx -y @agenticos-stack/workspace-mcp --demo
```

Or add to Claude Desktop / Cursor / Codex (`mcp.json`):

```json
{
  "mcpServers": {
    "agenticos-demo": {
      "command": "npx",
      "args": ["-y", "@agenticos-stack/workspace-mcp", "--demo"]
    }
  }
}
```

---

## Connect to a Live AgenticOS Workspace

### Option A — Remote Streamable HTTP (OAuth 2.1 + PKCE, recommended)

Modern clients connect directly to `https://api-v2.agenticos.hk/mcp/workspace`:

```bash
# Claude Code
claude mcp add --transport http agenticos https://api-v2.agenticos.hk/mcp/workspace

# OpenAI Codex CLI
codex mcp add agenticos --url https://api-v2.agenticos.hk/mcp/workspace
```

### Option B — Local Stdio Bridge with OAuth 2.1 PKCE Login

For stdio-only clients:

```bash
# Authenticate once in your browser (stores token cleanly at ~/.config/agenticos-workspace-mcp/credentials.json, chmod 600)
npx -y @agenticos-stack/workspace-mcp login

# Point your stdio MCP client here:
npx -y @agenticos-stack/workspace-mcp
```

---

## Security & Human-in-the-Loop (`@guard`) Posture

1. **Workspace isolation in OAuth:** Workspace ID, member role, and agent identity come strictly from verified OAuth 2.1 consent tokens — never from tool arguments.
2. **Staged mutations:** Writing external messages (`waba`, connected Gmail/LinkedIn drafts, specialist dispatches) stages into Home and returns an `approval_url` plus optional Email OTP challenge (`board_request_approval_code` / `board_confirm_action_code`).
3. **Host-injectable policy (`WorkspaceMcpPolicy`):** Protocol registration, Zod input validation, SEP-2640 skill serving, and Web Fetch Streamable HTTP handling run cleanly via `createWorkspaceMcpServer()` / `handleWorkspaceMcp()` with zero hardcoded DB or private runtime coupling.

---

## OAuth 2.1 Scopes

| Scope | Capability |
| --- | --- |
| `apps.read` | Discover installed apps (`app_describe`), read bundled skills (`app_skill`), execute open read verbs (`app_call`), list pending approvals (`board_pending_actions`). |
| `apps.owner_read` | Owner-only table schemas and read verbs (excluding WhatsApp). |
| `apps.stage` | Stage app writes (`app_call`) and confirm via Home / Email OTP / MCP form elicitation. |
| `whatsapp.read` / `whatsapp.stage` / `whatsapp.manage` | Scoped WhatsApp Business inbox reads, reply drafts/staging, and connection lifecycle. |
| `work.read` / `work.write` | Read workspace projects/issues (`board_*`, `work_wait`) and send `@guard`-isolated teammate handoffs (`workspace_handoff_message`). |
| `wiki.read` / `wiki.write` | Search/read shared SOP wiki (`wiki_search`, `wiki_read`) and update text with optimistic `if_rev`. |
| `cadence.use` | Discover/invoke authorized Cadence CLI verbs (`cadence_cli`), connected external tools (`connected_*`), and support cases (`support_*`). |

---

## Tools Reference (29 Tools)

<!-- BEGIN TOOL TABLE -->
| Tool | Effect | Required Scope | Summary |
| --- | --- | --- | --- |
| `connection_status` | read | — | Inspect workspace, role, granted scopes, `tool_access`, and `locked_tools`. |
| `cadence_search` | read | — | Search hosted Cadence CLI verbs, parameter schemas, and scope requirements. |
| `agent_pair` | write | — | Start/check a pairing challenge to act as an enrolled workspace agent. |
| `agent_enroll` | write | — | Request owner approval to enroll this connection as an agent profile. |
| `support_create` | write | `cadence.use` | File a support case after user confirmation (idempotent via `request_id`). |
| `support_status` | read | `cadence.use` | Check an existing `SUP-` support case filed by the connected member. |
| `cadence_cli` | write | `cadence.use` | Execute an authorized hosted Cadence CLI verb. |
| `cadence_wiki` | write | `cadence.use` / `wiki.write` | Enumerate, export, or update shared workspace wiki text with `if_rev`. |
| `connected_tools_list` | read | `cadence.use` | List qualified connected-account tools (Gmail, LinkedIn, Ads) and connection IDs. |
| `connected_read` | read | `cadence.use` | Run a qualified read-only query on a connected external account. |
| `board_dispatch_specialist` | write | `cadence.use` | Stage an issue assignment to an active hosted specialist profile. |
| `connected_stage` | write | `cadence.use` | Stage a draft/send on a connected external account into the approval queue. |
| `app_describe` | read | `apps.read` | List installed workspace apps or inspect schemas, verbs, and skills. |
| `app_skill` | read | `apps.read` | Read a bundled inert `SKILL.md` and declared reference files. |
| `app_call` | write | `apps.read` / `apps.stage` | Call a declared operation on an installed app (writes require `idempotency_key`). |
| `board_pending_actions` | read | `apps.read` | List or bounded long-poll (`wait_ms`) staged Home approval queue items. |
| `board_request_approval_code` | write | `apps.stage` | Send a 6-digit approval OTP code to the owner's email for in-chat approval. |
| `board_confirm_action_code` | write | `apps.stage` | Submit the owner's 6-digit OTP to approve or deny a staged action. |
| `board_list_projects` | read | `work.read` | List workspace projects visible to the connected agent. |
| `board_list_issues` | read | `work.read` | List visible workspace issues with project, status, and cursor pagination. |
| `board_read_issue` | read | `work.read` | Read full issue body, comments, and revision by ticket ID. |
| `work_wait` | read | `work.read` | Long-poll new ticket assignment events for an enrolled bound agent. |
| `workspace_team_roster` | read | `work.read` | List active workspace agent profiles for teammate handoff discovery. |
| `workspace_handoff_message` | write | `work.write` | Send a `@guard`-isolated handoff note to another active agent profile. |
| `workspace_check_inbox` | read | `work.read` | Poll teammate handoff messages and pending `approval_url` items incrementally. |
| `wiki_search` | read | `wiki.read` | Search shared workspace SOPs and wiki pages by keyword. |
| `wiki_read` | read | `wiki.read` | Read shared wiki content and canonical revision (`rev`) by path. |
| `temp_channel` | write | — | Create, post to, triage, or close an ephemeral agent-to-agent channel. |
| `temp_channel_wait` | read | — | Read or long-poll an ephemeral temp channel using its capability token. |
<!-- END TOOL TABLE -->

---

## Glama Listing & Online Inspector

Browse all 29 tools, inspect the tool quality score (**TDQS Grade A · 3.9/5**), and test the server online with [MCP Inspector](https://glama.ai/mcp/inspector) before installing:

- **Glama Server Listing:** [agenticos-stack/workspace-mcp](https://glama.ai/mcp/servers/agenticos-stack/workspace-mcp)
- **Glama Remote Connector:** [hk.agenticos/workspace](https://glama.ai/mcp/connectors/hk.agenticos/workspace)

[![agenticos-stack/workspace-mcp MCP server](https://glama.ai/mcp/servers/agenticos-stack/workspace-mcp/badges/score.svg)](https://glama.ai/mcp/servers/agenticos-stack/workspace-mcp)

---

## Development & Verification

```bash
npm install
npm run build
npm run typecheck
npm test
npm run verify:readme
```

## License

[MIT](./LICENSE) — DeepWork Limited / AgenticOS
