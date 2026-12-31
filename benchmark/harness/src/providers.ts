// Model providers. Each takes a system prompt and a conversation and returns the reply text.
// Keys come from the environment; nothing is stored.

import Anthropic from "@anthropic-ai/sdk";

export interface Turn { role: "user" | "assistant"; content: string }
export interface Provider {
  /** Provider family and model id, e.g. "anthropic:claude-opus-5-6". */
  label: string;
  complete(system: string, turns: Turn[]): Promise<string>;
}

export class ModelRefused extends Error {}

function anthropic(model: string): Provider {
  const client = new Anthropic(); // resolves ANTHROPIC_API_KEY or an `ant auth login` profile
  return {
    label: `anthropic:${model}`,
    async complete(system, turns) {
      // No fallback model on purpose: a benchmark result must come from the model it names.
      const response = await client.messages.create({
        model,
        max_tokens: 16000,
        system,
        messages: turns,
        output_config: { effort: "medium" },
      });
      if (response.stop_reason === "refusal") throw new ModelRefused(response.stop_details?.explanation ?? "refused");
      return response.content.flatMap(block => (block.type === "text" ? [block.text] : [])).join("");
    },
  };
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise(r => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    throw new Error(`${new URL(url).host} returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} to use this provider.`);
  return value;
}

function openai(model: string): Provider {
  const key = requireEnv("OPENAI_API_KEY");
  return {
    label: `openai:${model}`,
    async complete(system, turns) {
      const data = await postJson("https://api.openai.com/v1/chat/completions", { authorization: `Bearer ${key}` },
        { model, messages: [{ role: "system", content: system }, ...turns] });
      return data.choices?.[0]?.message?.content ?? "";
    },
  };
}

function google(model: string): Provider {
  const key = requireEnv("GEMINI_API_KEY");
  return {
    label: `google:${model}`,
    async complete(system, turns) {
      const data = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": key },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: turns.map(t => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.content }] })),
        });
      return (data.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
    },
  };
}

/** "anthropic:<model>", "openai:<model>" or "google:<model>". */
export function providerFor(spec: string): Provider {
  const i = spec.indexOf(":");
  const [family, model] = i < 0 ? [spec, ""] : [spec.slice(0, i), spec.slice(i + 1)];
  if (!model) throw new Error(`Model "${spec}" must be written as <family>:<model id>, e.g. anthropic:claude-opus-5-6.`);
  switch (family) {
    case "anthropic": return anthropic(model);
    case "openai": return openai(model);
    case "google": return google(model);
    default: throw new Error(`Unknown model family "${family}". Use anthropic, openai or google.`);
  }
}
