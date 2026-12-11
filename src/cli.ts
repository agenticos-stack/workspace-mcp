#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  loadStoredCredentials,
  loginWorkspaceMcpOAuth,
  removeStoredCredential,
  resolveAccessToken,
} from "./oauth.js";
import { startWorkspaceMcpDemoStdio, startWorkspaceMcpRemoteStdio } from "./stdio.js";

export const DEFAULT_REMOTE_MCP_URL = "https://api-v2.agenticos.hk/mcp/workspace";

function readPackageVersion(): string {
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Fall back when bundled without package.json.
  }
  return "1.0.1";
}

export const PACKAGE_VERSION = readPackageVersion();

export type CliCommand = "serve" | "login" | "logout" | "whoami";

export type CliOptions = {
  command: CliCommand;
  demo: boolean;
  url: string;
  tokenEnv: string;
  help: boolean;
  version: boolean;
};

export function parseCliArgs(argv: readonly string[]): CliOptions {
  let command: CliCommand = "serve";
  let demo = false;
  let url = DEFAULT_REMOTE_MCP_URL;
  let tokenEnv = "AGENTICOS_MCP_TOKEN";
  let help = false;
  let version = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (i === 0 && (arg === "login" || arg === "logout" || arg === "whoami")) {
      command = arg;
      continue;
    }
    if (arg === "--demo") demo = true;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--version" || arg === "-v") version = true;
    else if (arg === "--url" && argv[i + 1]) {
      url = argv[i + 1]!;
      i += 1;
    } else if (arg.startsWith("--url=")) {
      url = arg.slice("--url=".length);
    } else if (arg === "--token-env" && argv[i + 1]) {
      tokenEnv = argv[i + 1]!;
      i += 1;
    } else if (arg.startsWith("--token-env=")) {
      tokenEnv = arg.slice("--token-env=".length);
    }
  }

  return { command, demo, url, tokenEnv, help, version };
}

export function cliHelpText(): string {
  return [
    "agenticos-workspace-mcp — Official AgenticOS Workspace MCP Server & CLI",
    "",
    "Usage:",
    "  agenticos-workspace-mcp --demo                 Run local no-signup sandbox over stdio",
    "  agenticos-workspace-mcp login [--url <url>]    Authenticate via OAuth 2.1 + PKCE",
    "  agenticos-workspace-mcp whoami [--url <url>]   Inspect saved OAuth credential status",
    "  agenticos-workspace-mcp logout [--url <url>]   Remove saved OAuth credentials",
    "  agenticos-workspace-mcp [--url <url>]          Bridge stdio JSON-RPC to remote Streamable HTTP",
    "",
    "Options:",
    "  --demo                    Start the in-memory HK workspace sandbox (no token required)",
    `  --url <url>               Remote Streamable HTTP endpoint (default: ${DEFAULT_REMOTE_MCP_URL})`,
    "  --token-env <ENV_VAR>     Environment variable holding Bearer token (default: AGENTICOS_MCP_TOKEN)",
    "  -h, --help                Show help",
    "  -v, --version             Show version",
  ].join("\n");
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(`${cliHelpText()}\n`);
    return;
  }
  if (opts.version) {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return;
  }
  if (opts.command === "login") {
    const stored = await loginWorkspaceMcpOAuth({ resourceUrl: opts.url });
    process.stdout.write(
      `Authenticated to ${stored.resourceUrl} (scopes: ${stored.scope ?? "granted"}).\n`,
    );
    return;
  }
  if (opts.command === "logout") {
    removeStoredCredential(opts.url);
    process.stdout.write(`Removed stored credentials for ${opts.url}.\n`);
    return;
  }
  if (opts.command === "whoami") {
    const cred = loadStoredCredentials()[opts.url];
    if (!cred) {
      process.stdout.write(`Not logged in for ${opts.url}.\n`);
      return;
    }
    process.stdout.write(
      JSON.stringify(
        {
          resourceUrl: cred.resourceUrl,
          authorizationServer: cred.authorizationServer,
          scope: cred.scope ?? null,
          expiresAt: cred.expiresAtMs ? new Date(cred.expiresAtMs).toISOString() : null,
        },
        null,
        2,
      ) + "\n",
    );
    return;
  }
  if (opts.demo) {
    startWorkspaceMcpDemoStdio({ version: PACKAGE_VERSION });
    return;
  }
  startWorkspaceMcpRemoteStdio({
    url: opts.url,
    tokenProvider: () =>
      resolveAccessToken({
        resourceUrl: opts.url,
        tokenEnvVar: opts.tokenEnv,
      }),
  });
}

function isCliEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
  } catch {
    return import.meta.url === pathToFileURL(entry).href;
  }
}

if (isCliEntrypoint()) {
  void main().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
