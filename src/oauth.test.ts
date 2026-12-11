import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  discoverProtectedResourceMetadata,
  generatePkcePair,
  loadStoredCredentials,
  removeStoredCredential,
  resolveAccessToken,
  saveStoredCredential,
} from "./oauth.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("OAuth 2.1 PKCE, RFC 9728 discovery, and credential store", () => {
  it("generates S256 PKCE verifier and challenge", () => {
    const pkce = generatePkcePair();
    expect(pkce.method).toBe("S256");
    expect(pkce.verifier.length).toBeGreaterThanOrEqual(43);
    expect(pkce.challenge).not.toBe(pkce.verifier);
  });

  it("discovers RFC 9728 metadata from WWW-Authenticate header", async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url === "https://api.example.test/mcp/workspace") {
        return new Response("Unauthorized", {
          status: 401,
          headers: {
            "www-authenticate":
              'Bearer resource_metadata="https://api.example.test/.well-known/oauth-protected-resource/mcp/workspace"',
          },
        });
      }
      return new Response(
        JSON.stringify({
          resource: "https://api.example.test/mcp/workspace",
          authorization_servers: ["https://api.example.test/oauth"],
          scopes_supported: ["work.read", "wiki.read"],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const meta = await discoverProtectedResourceMetadata(
      "https://api.example.test/mcp/workspace",
      mockFetch,
    );
    expect(meta.authorization_servers).toEqual(["https://api.example.test/oauth"]);
    expect(calls).toHaveLength(2);
  });

  it("persists credentials with 0600 permissions and refreshes expired access tokens", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ws-mcp-cred-"));
    tempDirs.push(dir);
    const storePath = join(dir, "credentials.json");

    saveStoredCredential(
      {
        resourceUrl: "https://api.example.test/mcp/workspace",
        authorizationServer: "https://api.example.test/oauth",
        tokenEndpoint: "https://api.example.test/oauth/token",
        clientId: "cli-test",
        accessToken: "expired-tok",
        refreshToken: "refresh-1",
        expiresAtMs: Date.now() - 10_000,
      },
      storePath,
    );

    const mode = statSync(storePath).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(loadStoredCredentials(storePath)["https://api.example.test/mcp/workspace"]?.clientId).toBe(
      "cli-test",
    );

    const token = await resolveAccessToken({
      resourceUrl: "https://api.example.test/mcp/workspace",
      credentialPath: storePath,
      fetchFn: async () =>
        new Response(
          JSON.stringify({ access_token: "fresh-tok", refresh_token: "refresh-2", expires_in: 3600 }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    expect(token).toBe("fresh-tok");
    expect(
      loadStoredCredentials(storePath)["https://api.example.test/mcp/workspace"]?.refreshToken,
    ).toBe("refresh-2");

    removeStoredCredential("https://api.example.test/mcp/workspace", storePath);
    expect(loadStoredCredentials(storePath)).toEqual({});
  });
});
