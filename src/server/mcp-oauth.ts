import type { OAuthClientInformation, OAuthClientProvider, OAuthTokens } from "@ai-sdk/mcp";
import { randomBytes } from "node:crypto";
import { getSetting, setSetting } from "./db";
import { seal, unseal } from "./vault";

/**
 * Browser sign-in ("Allow access") for connections to hosted MCP servers. The sign-in state of each connection
 * (tokens, the client the server registered for us, the one-time verifier and state) is kept as one encrypted
 * record in the settings table, keyed by connection id, using the Vault's key.
 */
type Saved = {
  redirect?: string;
  tokens?: OAuthTokens;
  client?: OAuthClientInformation;
  dynamic?: boolean; // the server registered this client for us (as opposed to one you typed in)
  verifier?: string;
  state?: string;
  authUrl?: string;
};

const slot = (id: string) => `mcpauth:${id}`;

export function readAuth(id: string): Saved {
  const raw = getSetting(slot(id));
  if (!raw) return {};
  try {
    return JSON.parse(unseal(raw)) as Saved;
  } catch {
    return {}; // unreadable (the Vault secret changed): the connection simply asks to sign in again
  }
}
const write = (id: string, s: Saved) => setSetting(slot(id), seal(JSON.stringify(s)));
export const patchAuth = (id: string, p: Partial<Saved>) => write(id, { ...readAuth(id), ...p });
export const clearAuth = (id: string) => setSetting(slot(id), "");

/** For services that do not register clients automatically: you supply the client id (and secret) they gave you. */
export const presetClient = (id: string, client_id: string, client_secret?: string) => patchAuth(id, { client: { client_id, ...(client_secret ? { client_secret } : {}) }, dynamic: false });

export function oauthProvider(id: string): OAuthClientProvider {
  const redirect = () => readAuth(id).redirect ?? "http://127.0.0.1:3000/api/mcp/oauth/callback";
  return {
    get redirectUrl() {
      return redirect();
    },
    get clientMetadata() {
      return {
        client_name: "GhostDesk",
        redirect_uris: [redirect()],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: readAuth(id).client?.client_secret ? "client_secret_post" : "none",
      };
    },
    clientInformation: () => readAuth(id).client,
    saveClientInformation: (client) => patchAuth(id, { client, dynamic: true }),
    isClientInformationDynamicallyRegistered: () => !!readAuth(id).dynamic,
    tokens: () => readAuth(id).tokens,
    saveTokens: (tokens) => patchAuth(id, { tokens }),
    redirectToAuthorization: (url) => patchAuth(id, { authUrl: url.toString() }), // the UI opens it; nothing is opened from the server
    saveCodeVerifier: (verifier) => patchAuth(id, { verifier }),
    codeVerifier: () => {
      const v = readAuth(id).verifier;
      if (!v) throw new Error("No sign-in is in progress for this connection");
      return v;
    },
    state: () => randomBytes(16).toString("hex"),
    saveState: (state) => patchAuth(id, { state }),
    storedState: () => readAuth(id).state,
    invalidateCredentials: (scope) => {
      const s = readAuth(id);
      if (scope === "all") write(id, { redirect: s.redirect });
      else if (scope === "tokens") write(id, { ...s, tokens: undefined });
      else if (scope === "client") write(id, { ...s, client: undefined, dynamic: undefined });
      else write(id, { ...s, verifier: undefined });
    },
  };
}
