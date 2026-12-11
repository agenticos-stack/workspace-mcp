import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type ProtectedResourceMetadata = {
  resource: string;
  authorization_servers: string[];
  scopes_supported?: string[];
};

export type AuthorizationServerMetadata = {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
};

export type StoredOAuthCredential = {
  resourceUrl: string;
  authorizationServer: string;
  tokenEndpoint: string;
  clientId: string;
  accessToken: string;
  refreshToken?: string | undefined;
  expiresAtMs?: number | undefined;
  scope?: string | undefined;
};

export function defaultCredentialStorePath(): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  const base = xdg && xdg.length > 0 ? xdg : join(homedir(), ".config");
  return join(base, "agenticos-workspace-mcp", "credentials.json");
}

function base64UrlEncode(buf: Uint8Array): string {
  return Buffer.from(buf)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function generatePkcePair(): { verifier: string; challenge: string; method: "S256" } {
  const verifier = base64UrlEncode(randomBytes(32));
  const challenge = base64UrlEncode(createHash("sha256").update(verifier).digest());
  return { verifier, challenge, method: "S256" };
}

export function loadStoredCredentials(
  filePath = defaultCredentialStorePath(),
): Record<string, StoredOAuthCredential> {
  if (!existsSync(filePath)) return {};
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return raw as Record<string, StoredOAuthCredential>;
  } catch {
    return {};
  }
}

export function saveStoredCredential(
  cred: StoredOAuthCredential,
  filePath = defaultCredentialStorePath(),
): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const existing = loadStoredCredentials(filePath);
  existing[cred.resourceUrl] = cred;
  writeFileSync(filePath, `${JSON.stringify(existing, null, 2)}\n`, { mode: 0o600 });
  chmodSync(filePath, 0o600);
}

export function removeStoredCredential(
  resourceUrl?: string,
  filePath = defaultCredentialStorePath(),
): void {
  if (!resourceUrl) {
    rmSync(filePath, { force: true });
    return;
  }
  const existing = loadStoredCredentials(filePath);
  delete existing[resourceUrl];
  if (Object.keys(existing).length === 0) {
    rmSync(filePath, { force: true });
    return;
  }
  writeFileSync(filePath, `${JSON.stringify(existing, null, 2)}\n`, { mode: 0o600 });
  chmodSync(filePath, 0o600);
}

export async function discoverProtectedResourceMetadata(
  mcpUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<ProtectedResourceMetadata> {
  const target = new URL(mcpUrl);
  const probe = await fetchFn(mcpUrl, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });

  let metadataUrl: string | null = null;
  const wwwAuth = probe.headers.get("www-authenticate") ?? "";
  const match = wwwAuth.match(/resource_metadata="([^"]+)"/i);
  if (match?.[1]) {
    metadataUrl = match[1];
  } else {
    metadataUrl = `${target.origin}/.well-known/oauth-protected-resource${target.pathname}`;
  }

  const res = await fetchFn(metadataUrl, { headers: { accept: "application/json" } });
  if (!res.ok) {
    throw new Error(
      `Failed to fetch OAuth protected resource metadata from ${metadataUrl} (HTTP ${res.status})`,
    );
  }
  const data = (await res.json()) as ProtectedResourceMetadata;
  if (!Array.isArray(data.authorization_servers) || data.authorization_servers.length === 0) {
    throw new Error(`Protected resource metadata at ${metadataUrl} lists no authorization_servers`);
  }
  return data;
}

export async function fetchAuthorizationServerMetadata(
  issuerUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<AuthorizationServerMetadata> {
  const base = issuerUrl.replace(/\/+$/, "");
  const res = await fetchFn(`${base}/.well-known/oauth-authorization-server`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch authorization server metadata from ${base} (HTTP ${res.status})`);
  }
  return (await res.json()) as AuthorizationServerMetadata;
}

async function waitForLoopbackCallback(): Promise<{
  redirectUri: string;
  waitForCode: Promise<{ code: string; state: string | null }>;
  close: () => void;
}> {
  let resolveCallback!: (value: { code: string; state: string | null }) => void;
  let rejectCallback!: (err: Error) => void;
  const waitForCode = new Promise<{ code: string; state: string | null }>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (reqUrl.pathname !== "/callback") {
      res.writeHead(404).end("Not found");
      return;
    }
    const err = reqUrl.searchParams.get("error");
    const errDesc = reqUrl.searchParams.get("error_description");
    if (err) {
      res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
      res.end(`<p>Authorization failed: ${err} ${errDesc ?? ""}</p>`);
      rejectCallback(new Error(`OAuth authorization failed: ${err} ${errDesc ?? ""}`.trim()));
      return;
    }
    const code = reqUrl.searchParams.get("code");
    const state = reqUrl.searchParams.get("state");
    if (!code) {
      res.writeHead(400).end("Missing authorization code");
      rejectCallback(new Error("Missing OAuth authorization code"));
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(
      "<!doctype html><html><body><h2>AgenticOS Workspace MCP connected</h2><p>You can close this tab and return to your terminal.</p></body></html>",
    );
    resolveCallback({ code, state });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("Failed to bind loopback callback port");
  }
  return {
    redirectUri: `http://127.0.0.1:${addr.port}/callback`,
    waitForCode,
    close: () => server.close(),
  };
}

/** Perform interactive OAuth 2.1 + PKCE login and save encrypted/0600 credentials locally. */
export async function loginWorkspaceMcpOAuth(options: {
  resourceUrl: string;
  scopes?: readonly string[] | undefined;
  fetchFn?: typeof fetch | undefined;
  openUrlFn?: ((url: string) => void) | undefined;
}): Promise<StoredOAuthCredential> {
  const fetchFn = options.fetchFn ?? fetch;
  const resourceMeta = await discoverProtectedResourceMetadata(options.resourceUrl, fetchFn);
  const authServer = resourceMeta.authorization_servers[0]!;
  const asMeta = await fetchAuthorizationServerMetadata(authServer, fetchFn);

  const loopback = await waitForLoopbackCallback();
  try {
    let clientId = "agenticos-workspace-mcp-cli";
    if (asMeta.registration_endpoint) {
      const dcr = await fetchFn(asMeta.registration_endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          client_name: "AgenticOS Workspace MCP CLI",
          redirect_uris: [loopback.redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        }),
      });
      if (dcr.ok) {
        const reg = (await dcr.json()) as { client_id?: string };
        if (typeof reg.client_id === "string" && reg.client_id.length > 0) {
          clientId = reg.client_id;
        }
      }
    }

    const pkce = generatePkcePair();
    const state = base64UrlEncode(randomBytes(16));
    const scopes =
      options.scopes ??
      resourceMeta.scopes_supported ?? ["apps.read", "work.read", "wiki.read"];

    const authUrl = new URL(asMeta.authorization_endpoint);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", loopback.redirectUri);
    authUrl.searchParams.set("code_challenge", pkce.challenge);
    authUrl.searchParams.set("code_challenge_method", pkce.method);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("resource", options.resourceUrl);
    authUrl.searchParams.set("scope", scopes.join(" "));

    if (options.openUrlFn) {
      options.openUrlFn(authUrl.toString());
    } else {
      process.stderr.write(
        `\nOpen this URL in your browser to authorize AgenticOS Workspace MCP:\n\n  ${authUrl.toString()}\n\nWaiting for callback on ${loopback.redirectUri} ...\n`,
      );
    }

    const { code, state: returnedState } = await loopback.waitForCode;
    if (returnedState !== state) {
      throw new Error("OAuth state mismatch");
    }

    const tokenRes = await fetchFn(asMeta.token_endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: loopback.redirectUri,
        client_id: clientId,
        code_verifier: pkce.verifier,
        resource: options.resourceUrl,
      }),
    });
    if (!tokenRes.ok) {
      throw new Error(`OAuth token exchange failed (HTTP ${tokenRes.status})`);
    }
    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    const stored: StoredOAuthCredential = {
      resourceUrl: options.resourceUrl,
      authorizationServer: asMeta.issuer,
      tokenEndpoint: asMeta.token_endpoint,
      clientId,
      accessToken: tokens.access_token,
      ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
      ...(typeof tokens.expires_in === "number"
        ? { expiresAtMs: Date.now() + tokens.expires_in * 1000 }
        : {}),
      ...(tokens.scope ? { scope: tokens.scope } : {}),
    };
    saveStoredCredential(stored);
    return stored;
  } finally {
    loopback.close();
  }
}

/** Resolve a valid Bearer token from env override or stored OAuth credentials (auto-refreshing if expired). */
export async function resolveAccessToken(options: {
  resourceUrl: string;
  tokenEnvVar?: string | undefined;
  credentialPath?: string | undefined;
  fetchFn?: typeof fetch | undefined;
}): Promise<string | undefined> {
  const envName = options.tokenEnvVar ?? "AGENTICOS_MCP_TOKEN";
  const envToken = process.env[envName]?.trim();
  if (envToken) return envToken;

  const storePath = options.credentialPath ?? defaultCredentialStorePath();
  const stored = loadStoredCredentials(storePath)[options.resourceUrl];
  if (!stored) return undefined;

  const expiringSoon =
    stored.expiresAtMs !== undefined && Date.now() >= stored.expiresAtMs - 60_000;
  if (!expiringSoon) return stored.accessToken;
  if (!stored.refreshToken) return undefined;

  const fetchFn = options.fetchFn ?? fetch;
  const res = await fetchFn(stored.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: stored.refreshToken,
      client_id: stored.clientId,
      resource: stored.resourceUrl,
    }),
  });
  if (!res.ok) return undefined;
  const refreshed = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!refreshed.access_token) return undefined;

  const updated: StoredOAuthCredential = {
    ...stored,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token ?? stored.refreshToken,
    ...(typeof refreshed.expires_in === "number"
      ? { expiresAtMs: Date.now() + refreshed.expires_in * 1000 }
      : {}),
    ...(refreshed.scope ? { scope: refreshed.scope } : {}),
  };
  saveStoredCredential(updated, storePath);
  return updated.accessToken;
}
