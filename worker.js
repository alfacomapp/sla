const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const corsHeaders = buildCorsHeaders(origin, env.CORS_ALLOWED_ORIGIN);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return json({ ok: false, error: "Method not allowed" }, 405, corsHeaders);
    }

    if (!env.APPS_SCRIPT_URL || !env.APPS_SCRIPT_TOKEN) {
      return json({ ok: false, error: "Worker environment is not configured" }, 500, corsHeaders);
    }

    let payload;
    try {
      payload = await request.json();
    } catch (error) {
      return json({ ok: false, error: "Invalid JSON request" }, 400, corsHeaders);
    }

    const targetUrl = new URL(env.APPS_SCRIPT_URL);
    targetUrl.searchParams.set("token", env.APPS_SCRIPT_TOKEN);

    try {
      const upstream = await fetch(targetUrl.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8"
        },
        body: JSON.stringify(payload),
        redirect: "follow"
      });

      const text = await upstream.text();
      return new Response(text || JSON.stringify({ ok: false, error: "Empty backend response" }), {
        status: upstream.status,
        headers: {
          ...JSON_HEADERS,
          ...corsHeaders
        }
      });
    } catch (error) {
      return json({ ok: false, error: "Backend proxy failed" }, 502, corsHeaders);
    }
  }
};

function buildCorsHeaders(origin, allowedOrigin) {
  const configured = allowedOrigin || "*";
  const allowOrigin = configured === "*" ? "*" : configured.split(",").map((item) => item.trim()).includes(origin) ? origin : configured.split(",")[0].trim();

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...JSON_HEADERS,
      ...headers
    }
  });
}
