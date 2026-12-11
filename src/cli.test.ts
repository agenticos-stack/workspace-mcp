import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { cliHelpText, DEFAULT_REMOTE_MCP_URL, parseCliArgs } from "./cli.js";

const execFileAsync = promisify(execFile);

const DIST_CLI = resolve(new URL("..", import.meta.url).pathname, "dist", "cli.js");

describe("CLI argument parsing and compiled stdio --demo", () => {
  it("parses commands and flags cleanly", () => {
    expect(parseCliArgs(["--demo"])).toMatchObject({
      command: "serve",
      demo: true,
      url: DEFAULT_REMOTE_MCP_URL,
    });
    expect(parseCliArgs(["login", "--url=https://custom.example/mcp"])).toMatchObject({
      command: "login",
      url: "https://custom.example/mcp",
    });
    expect(parseCliArgs(["whoami"])).toMatchObject({ command: "whoami" });
    expect(parseCliArgs(["logout"])).toMatchObject({ command: "logout" });
    expect(cliHelpText()).toContain("--demo");
  });

  it("serves real JSON-RPC over compiled dist/cli.js --demo", async () => {
    const child = spawn("node", [DIST_CLI, "--demo"], { stdio: ["pipe", "pipe", "pipe"] });
    const responses: Array<Record<string, unknown>> = [];
    let stdoutBuf = "";
    let stderrBuf = "";

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuf += chunk.toString("utf8");
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        responses.push(JSON.parse(line) as Record<string, unknown>);
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
    });

    const waitFor = async (count: number) => {
      const deadline = Date.now() + 8_000;
      while (responses.length < count) {
        if (Date.now() > deadline) {
          throw new Error(
            `Timed out waiting for ${count} stdio responses (${responses.length}); stderr=${stderrBuf}`,
          );
        }
        await new Promise((r) => setTimeout(r, 20));
      }
    };

    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "node-stdio-test", version: "1.0.0" },
        },
      })}\n`,
    );
    await waitFor(1);

    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "app_call",
          arguments: {
            app: "meeting-minutes",
            operation: "records.update",
            idempotency_key: "stdio-test-1",
            args: { id: "mtg_demo_01", status: "reviewed" },
          },
        },
      })}\n`,
    );
    await waitFor(3);

    child.stdin.end();
    const exitCode = await new Promise<number | null>((resolveExit) => {
      child.on("close", resolveExit);
    });
    expect(exitCode).toBe(0);

    const listResp = responses.find((r) => r.id === 2);
    const tools = ((listResp?.result as { tools?: Array<{ name: string }> })?.tools ?? []).map(
      (t) => t.name,
    );
    expect(tools).toHaveLength(29);

    const callResp = responses.find((r) => r.id === 3);
    expect((callResp?.result as { structuredContent?: Record<string, unknown> }).structuredContent).toMatchObject({
      staged: true,
      approval_state: "pending_owner_approval",
    });
  });

  it("executes main() when invoked via a symlinked bin wrapper (npx behavior)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "workspace-mcp-bin-"));
    try {
      const linkPath = join(dir, "agenticos-workspace-mcp");
      symlinkSync(DIST_CLI, linkPath);
      const { stdout } = await execFileAsync("node", [linkPath, "--help"]);
      expect(stdout).toContain("agenticos-workspace-mcp");
      expect(stdout).toContain("--demo");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
