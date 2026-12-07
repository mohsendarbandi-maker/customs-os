import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_REPOSITORY = "mohsendarbandi-maker/customs-os";
const TABLES = new Set([
  "customs_declaration_workflow_events",
  "message_logs",
  "messenger_report_runs",
  "chat_messages",
  "knowledge_sources",
  "knowledge_page_extractions",
  "knowledge_chunks",
]);

async function isAuthorizedGitHubActionsRequest(req: Request): Promise<boolean> {
  const token = req.headers.get("x-github-token")?.trim();
  if (!token) return false;

  try {
    const response = await fetch(`https://api.github.com/repos/${ALLOWED_REPOSITORY}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "customs-os-legacy-export",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;

    const repository = await response.json();
    return typeof repository?.full_name === "string"
      && repository.full_name.toLowerCase() === ALLOWED_REPOSITORY.toLowerCase()
      && repository.private === true;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") {
    return new Response("method not allowed", { status: 405 });
  }

  if (!await isAuthorizedGitHubActionsRequest(req)) {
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
