import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_REPOSITORY = "mohsendarbandi-maker/customs-os";
const ALLOWED_REPOSITORY_ID = "1355161228";
const ALLOWED_AUDIENCE = "customs-os-legacy-export";
const EXPECTED_ISSUER = "https://token.actions.githubusercontent.com";
const EXPECTED_WORKFLOW_REF = "mohsendarbandi-maker/customs-os/.github/workflows/import-legacy.yml@refs/heads/main";
const JWKS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";
const TABLES = new Set([
  "customs_declaration_workflow_events",
  "message_logs",
  "messenger_report_runs",
  "chat_messages",
  "knowledge_sources",
  "knowledge_page_extractions",
  "knowledge_chunks",
]);

interface GitHubSigningKey extends JsonWebKey {
  kid?: string;
}

let jwksCache: { keys: GitHubSigningKey[]; expiresAt: number } | null = null;

function decodeBase64Url(value: string): ArrayBuffer {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return buffer;
}

function decodeJwtJson<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(part))) as T;
}

async function getSigningKeys(forceRefresh = false): Promise<GitHubSigningKey[]> {
  if (!forceRefresh && jwksCache && jwksCache.expiresAt > Date.now()) {
    return jwksCache.keys;
  }

  const response = await fetch(JWKS_URL, {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("GitHub OIDC signing keys are unavailable.");

  const payload = await response.json() as { keys?: GitHubSigningKey[] };
  if (!Array.isArray(payload.keys) || payload.keys.length === 0) {
    throw new Error("GitHub OIDC signing-key set is empty.");
  }

  jwksCache = { keys: payload.keys, expiresAt: Date.now() + 10 * 60_000 };
  return payload.keys;
}

async function verifyGitHubActionsOidcToken(token: string): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;

  try {
    const header = decodeJwtJson<{ alg?: string; kid?: string }>(parts[0]);
    const claims = decodeJwtJson<Record<string, unknown>>(parts[1]);
    if (header.alg !== "RS256" || typeof header.kid !== "string") return false;

    const now = Math.floor(Date.now() / 1000);
    const issuedAt = Number(claims.iat);
    const expiresAt = Number(claims.exp);
    const notBefore = claims.nbf === undefined ? 0 : Number(claims.nbf);
    const audience = claims.aud;
    const audienceMatches = audience === ALLOWED_AUDIENCE
      || (Array.isArray(audience) && audience.includes(ALLOWED_AUDIENCE));
    const workflowRef = claims.workflow_ref;

    if (
      claims.iss !== EXPECTED_ISSUER
      || !audienceMatches
      || claims.repository !== ALLOWED_REPOSITORY
      || String(claims.repository_id) !== ALLOWED_REPOSITORY_ID
      || claims.event_name !== "workflow_dispatch"
      || claims.environment !== "production"
      || typeof workflowRef !== "string"
      || workflowRef !== EXPECTED_WORKFLOW_REF
      || !Number.isFinite(issuedAt)
      || !Number.isFinite(expiresAt)
      || issuedAt > now + 30
      || now - issuedAt > 10 * 60
      || expiresAt <= now
      || (notBefore > 0 && notBefore > now + 30)
    ) {
      return false;
    }

    let key = (await getSigningKeys()).find((candidate) => candidate.kid === header.kid);
    if (!key) {
      key = (await getSigningKeys(true)).find((candidate) => candidate.kid === header.kid);
    }
    if (!key || key.kty !== "RSA") return false;

    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      key,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const validSignature = await crypto.subtle.verify(
      { name: "RSASSA-PKCS1-v1_5" },
      cryptoKey,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1]),
    );
    return validSignature;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") {
    return new Response("method not allowed", { status: 405 });
  }

  const oidcToken = req.headers.get("x-github-oidc-token")?.trim();
  if (!oidcToken || !await verifyGitHubActionsOidcToken(oidcToken)) {
    return new Response("forbidden", { status: 403 });
  }

  const url = new URL(req.url);
  const table = url.searchParams.get("table") ?? "";
  if (!TABLES.has(table)) {
    return new Response("unknown table", { status: 400 });
  }

  const offsetValue = Number(url.searchParams.get("offset") ?? "0");
  const limitValue = Number(url.searchParams.get("limit") ?? "50");
  if (!Number.isSafeInteger(offsetValue) || offsetValue < 0
    || !Number.isSafeInteger(limitValue) || limitValue < 1) {
    return new Response("invalid pagination", { status: 400 });
  }

  const offset = offsetValue;
  const limit = Math.min(200, limitValue);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response("export source is not configured", { status: 503 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });
  const { data, error, count } = await supabase
    .from(table)
    .select("*", { count: "exact" })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    return new Response(JSON.stringify({ error: "source query failed" }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }

  return new Response(JSON.stringify({
    table,
    offset,
    limit,
    total: count,
    rows: data,
  }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
});
