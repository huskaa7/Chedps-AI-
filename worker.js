import { handler as chedpsAiHandler } from "./netlify/functions/chedps-ai.mjs";
import { handler as groupGuardHandler } from "./netlify/functions/group-guard.mjs";

async function dispatch(fn, request, url, env) {
  const headers = {};
  for (const [k, v] of request.headers.entries()) {
    headers[k.toLowerCase()] = v;
  }
  const queryStringParameters = {};
  for (const [k, v] of url.searchParams.entries()) {
    queryStringParameters[k] = v;
  }
  const body = request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS"
    ? ""
    : await request.text();

  const res = await fn(
    {
      httpMethod: request.method,
      headers,
      queryStringParameters,
      body
    },
    env
  );

  return new Response(res.body ?? "", {
    status: res.statusCode || 200,
    headers: res.headers || { "Content-Type": "application/json; charset=utf-8" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;

    if (p === "/.netlify/functions/chedps-ai" || p === "/api/chedps-ai") {
      return dispatch(chedpsAiHandler, request, url, env);
    }
    if (p === "/.netlify/functions/group-guard" || p === "/api/group-guard") {
      return dispatch(groupGuardHandler, request, url, env);
    }
    if (p === "/group") {
      return Response.redirect(url.origin + "/group/", 301);
    }
    return env.ASSETS.fetch(request);
  }
};
