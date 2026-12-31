// A minimal Model Context Protocol server: JSON-RPC 2.0, tools only.
// handleMessage is transport-free; serveStdio wires it to newline-delimited
// JSON on stdin/stdout, the MCP stdio transport.

import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { InvalidArguments, TOOLS } from "./tools.js";

export const SERVER_INFO = { name: "kinema", version: "1.0.0-beta.1" };
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Json = Record<string, any>;
const reply = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const failure = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

/** Handles one JSON-RPC message. Returns the response, or null for notifications. */
export function handleMessage(message: unknown): Json | null {
  if (typeof message !== "object" || message === null || Array.isArray(message) || (message as Json).jsonrpc !== "2.0" ||
      typeof (message as Json).method !== "string") {
    const id = (message as Json | null)?.id;
    // Responses from the client (no method) need no answer.
    if (message && typeof message === "object" && ("result" in message || "error" in message)) return null;
    return failure(id ?? null, -32600, "Invalid request.");
  }
  const { id, method, params } = message as Json;
  const isNotification = id === undefined;

  switch (method) {
    case "initialize": {
      const asked = params?.protocolVersion;
      return reply(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
        instructions: "Kinema is a language for camera choreography. Call kinema_describe before writing a script, " +
          "and kinema_validate after writing one.",
      });
    }
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case "tools/call": {
      const tool = TOOLS.find(t => t.name === params?.name);
      if (!tool) return failure(id, -32602, `Unknown tool: ${String(params?.name)}`);
      const args = params.arguments ?? {};
      if (typeof args !== "object" || Array.isArray(args)) return failure(id, -32602, "Tool arguments must be an object.");
      try {
        const result = tool.run(args);
        return reply(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false });
      } catch (e) {
        if (e instanceof InvalidArguments) return failure(id, -32602, e.message);
        return reply(id, { content: [{ type: "text", text: `Kinema tool failed: ${e instanceof Error ? e.message : String(e)}` }], isError: true });
      }
    }
    default:
      return isNotification ? null : failure(id, -32601, `Method not found: ${method}`);
  }
}

/** Serves MCP over stdio until the input closes. */
export function serveStdio(input: Readable = process.stdin, output: Writable = process.stdout): Promise<void> {
  const lines = createInterface({ input, crlfDelay: Infinity });
  const send = (message: Json) => output.write(JSON.stringify(message) + "\n");
  lines.on("line", line => {
    if (line.trim() === "") return;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      send(failure(null, -32700, "Parse error."));
      return;
    }
    const response = handleMessage(message);
    if (response) send(response);
  });
  return new Promise(resolve => lines.on("close", resolve));
}
