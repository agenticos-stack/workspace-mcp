import type { AuthInfo } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { WORKSPACE_MCP_SCOPES } from "./contracts.js";
import { createDemoWorkspaceMcpOperations, DEMO_AUTH_INFO } from "./demo.js";
import { handleWorkspaceMcp } from "./server.js";

async function mcpPost(
  body: unknown,
  authInfo: AuthInfo = DEMO_AUTH_INFO,
  operations = createDemoWorkspaceMcpOperations(),
): Promise<Record<string, unknown>> {
  const req = new Request("https://mcp.example.test/mcp/workspace", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
  });
  const res = await handleWorkspaceMcp(req, authInfo, operations);
  expect(res.status).toBe(200);
  const text = await res.text();
  if (res.headers.get("content-type")?.includes("text/event-stream")) {
    const dataLine = text
      .split(/\r?\n/)
      .find((line) => line.startsWith("data:"))
      ?.slice(5)
      .trim();
    return JSON.parse(dataLine ?? "{}") as Record<string, unknown>;
  }
  return JSON.parse(text) as Record<string, unknown>;
}

describe("@agenticos-stack/workspace-mcp protocol server", () => {
  it("initializes, lists all 29 tools, and exposes SEP-2640 skills", async () => {
    const init = await mcpPost({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "vitest", version: "1.0.0" },
      },
    });
    expect(init.result).toBeDefined();

    const list = await mcpPost({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const tools = ((list.result as { tools?: Array<{ name: string }> })?.tools ?? []).map(
      (t) => t.name,
    );
    expect(tools).toHaveLength(29);
    expect(tools).toEqual(
      expect.arrayContaining([
        "connection_status",
        "app_call",
        "board_list_issues",
        "wiki_search",
        "wiki_read",
      ]),
    );

    const skills = await mcpPost({ jsonrpc: "2.0", id: 3, method: "skills/list", params: {} });
    const skillUris = ((skills.result as { skills?: Array<{ uri: string }> })?.skills ?? []).map(
      (s) => s.uri,
    );
    expect(skillUris).toContain("skill://agenticos-workspace/SKILL.md");
    expect(skillUris).toContain("skill://apps/meeting-minutes/minutes-scribe/SKILL.md");

    const doc = await mcpPost({
      jsonrpc: "2.0",
      id: 4,
      method: "resources/read",
      params: { uri: "skill://agenticos-workspace/SKILL.md" },
    });
    const contents = (doc.result as { contents?: Array<{ text: string }> })?.contents ?? [];
    expect(contents[0]?.text).toContain("AgenticOS Workspace MCP Operating Guide");
  });

  it("handles demo reads and simulated staged approvals cleanly", async () => {
    const ops = createDemoWorkspaceMcpOperations();

    const status = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "connection_status", arguments: {} },
      },
      DEMO_AUTH_INFO,
      ops,
    );
    expect((status.result as { structuredContent?: Record<string, unknown> }).structuredContent).toMatchObject({
      mode: "demo_sandbox",
      tool_mode: "standard",
    });

    const wiki = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: { name: "wiki_search", arguments: { q: "Retention" } },
      },
      DEMO_AUTH_INFO,
      ops,
    );
    const hits = (
      (wiki.result as { structuredContent?: { results?: Array<{ path: string }> } })
        .structuredContent?.results ?? []
    ).map((r) => r.path);
    expect(hits).toContain("global/COMPANY.md");

    const missingKey = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "app_call",
          arguments: { app: "meeting-minutes", operation: "records.update", args: { id: "mtg_demo_01" } },
        },
      },
      DEMO_AUTH_INFO,
      ops,
    );
    expect((missingKey.result as { isError?: boolean }).isError).toBe(true);

    const staged = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "app_call",
          arguments: {
            app: "meeting-minutes",
            operation: "records.update",
            idempotency_key: "demo-1",
            args: { id: "mtg_demo_01", status: "reviewed" },
          },
        },
      },
      DEMO_AUTH_INFO,
      ops,
    );
    expect((staged.result as { structuredContent?: Record<string, unknown> }).structuredContent).toMatchObject({
      staged: true,
      approval_state: "pending_owner_approval",
    });
  });

  it("refuses mutating app_call when apps.stage scope is absent", async () => {
    const readOnly: AuthInfo = { ...DEMO_AUTH_INFO, scopes: [WORKSPACE_MCP_SCOPES.appsRead] };
    const res = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: {
          name: "app_call",
          arguments: {
            app: "meeting-minutes",
            operation: "records.create",
            idempotency_key: "k-1",
          },
        },
      },
      readOnly,
    );
    expect((res.result as { isError?: boolean }).isError).toBe(true);
    const errText = ((res.result as { content?: Array<{ text: string }> }).content ?? [])[0]?.text;
    expect(JSON.parse(errText ?? "{}")).toMatchObject({ code: "insufficient_scope" });
  });
});
