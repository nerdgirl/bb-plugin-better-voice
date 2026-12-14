// Better Voice — bb voice input through ElevenLabs Scribe.
//
// Registers a speech-to-text service for bb's microphone (web, iOS app,
// desktop). Each clip goes to ElevenLabs Scribe with your word list as key
// terms, then (optionally) through a quick Claude pass that removes ums, false
// starts and repeats without changing what you said.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

const STT_URL = "https://api.elevenlabs.io/v1/speech-to-text";
/** ElevenLabs allows 1000, but more than 100 key terms bills each clip as at least 20 s. */
const MAX_KEYTERMS = 100;
const TIDY_TIMEOUT_MS = 15_000;
/** Skip the tidy pass on clips this short: nothing to clean, and it saves 2 s. */
const TIDY_MIN_WORDS = 6;

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    apiKey: {
      type: "string",
      label: "ElevenLabs API key",
      description: "From elevenlabs.io → Developers → API keys. Needs speech-to-text access.",
      secret: true,
    },
    model: {
      type: "string",
      label: "Scribe model",
      description: "ElevenLabs model id. scribe_v2 is the documented default.",
      default: "scribe_v2",
    },
    language: {
      type: "string",
      label: "Language",
      description: "ISO code such as en. Leave empty to detect it per clip.",
      default: "en",
    },
    vocabulary: {
      type: "string",
      label: "Word list",
      description:
        "Names and terms to spell right, one per line or comma-separated (product names, people, project codenames). Up to 5 words each.",
      default: "",
      experimental_multiline: true,
    },
    tidy: {
      type: "boolean",
      label: "Tidy up with Claude",
      description:
        "Remove ums, false starts and repeated words, resolve \"no wait…\" corrections, and fix punctuation, through your claude CLI. Adds about 2 seconds.",
      default: true,
    },
    tidyModel: {
      type: "string",
      label: "Tidy-up model",
      description: "Passed to claude --model. sonnet handles spoken corrections reliably; haiku is cheaper but sometimes leaves them in.",
      default: "sonnet",
    },
    claudePath: {
      type: "string",
      label: "claude CLI path",
      description: "Leave empty to find it in ~/.local/bin or on PATH.",
      default: "",
    },
  });

  bb.experimental_aiServices.register({
    id: "elevenlabs-scribe",
    displayName: "ElevenLabs Scribe",
    status: async () => {
      const { apiKey } = await settings.get();
      return apiKey?.trim()
        ? { ready: true }
        : { ready: false, message: "Add your ElevenLabs API key in the Better Voice plugin settings" };
    },
    transcribe: async (audio, { signal, hint }) => {
      const config = await settings.get();
      const apiKey = config.apiKey?.trim();
      if (!apiKey) throw new Error("Add your ElevenLabs API key in the Better Voice plugin settings.");

      const started = Date.now();
      const keyterms = buildKeyterms(config.vocabulary ?? "", hint);
      const raw = await scribe(audio, {
        apiKey,
        model: config.model?.trim() || "scribe_v2",
        language: config.language?.trim() || null,
        keyterms,
        signal,
      });
      const sttMs = Date.now() - started;

      if (!config.tidy || raw.split(/\s+/).filter(Boolean).length < TIDY_MIN_WORDS) {
        bb.log.info(`transcribed ${audio.size}B in ${sttMs}ms (no tidy)`);
        return raw;
      }
      try {
        const tidied = await tidy(raw, keyterms, resolveClaude(config.claudePath ?? ""), config.tidyModel?.trim() || "sonnet", signal);
        const kept = acceptTidy(raw, tidied);
        bb.log.info(
          `transcribed ${audio.size}B in ${sttMs}ms, tidy ${Date.now() - started - sttMs}ms${kept === raw ? " (rejected, kept raw)" : ""}`,
        );
        return kept;
      } catch (error) {
        bb.log.warn(`tidy failed, using raw transcript: ${error instanceof Error ? error.message : String(error)}`);
        return raw;
      }
    },
  });

  bb.log.info("loaded");
}

/** Word list + bb's own hint → ElevenLabs key terms (≤50 chars, ≤5 words, no <>{}[]\). */
export function buildKeyterms(vocabulary: string, hint: string | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (term: string) => {
    const clean = term.replace(/[<>{}[\]\\]/g, " ").replace(/\s+/g, " ").trim();
    if (clean === "" || clean.length > 50 || clean.split(" ").length > 5) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  // Yours first, so they survive the cap.
  for (const term of vocabulary.split(/[\n,;]+/)) add(term);
  if (hint) {
    // bb's hint: keep only name-like words (capitals, digits, _ . - inside).
    for (const word of hint.split(/[\s,;]+/)) {
      const token = word.replace(/^[^\w]+|[^\w]+$/g, "");
      if (token.length > 1 && /[A-Z0-9_.\-]/.test(token.slice(1))) add(token);
    }
  }
  return out.slice(0, MAX_KEYTERMS);
}

async function scribe(
  audio: File,
  opts: { apiKey: string; model: string; language: string | null; keyterms: string[]; signal: AbortSignal },
): Promise<string> {
  const form = new FormData();
  form.append("model_id", opts.model);
  form.append("file", audio, audio.name || "voice.webm");
  form.append("tag_audio_events", "false");
  if (opts.language) form.append("language_code", opts.language);
  for (const term of opts.keyterms) form.append("keyterms", term);

  const response = await fetch(STT_URL, {
    method: "POST",
    headers: { "xi-api-key": opts.apiKey },
    body: form,
    signal: opts.signal,
  });
  if (!response.ok) {
    const body = (await response.text()).slice(0, 300);
    throw new Error(
      response.status === 401
        ? "ElevenLabs rejected the API key. Check it in the Better Voice plugin settings."
        : `ElevenLabs speech-to-text failed (${response.status}): ${body}`,
    );
  }
  const json = (await response.json()) as { text?: unknown };
  if (typeof json.text !== "string") throw new Error("ElevenLabs returned no transcript text");
  return json.text.trim();
}

function resolveClaude(configured: string): string {
  const trimmed = configured.trim();
  if (trimmed !== "") return trimmed.replace(/^~(?=\/)/, homedir());
  for (const candidate of [
    join(homedir(), ".local", "bin", "claude"),
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return "claude";
}

export function tidyPrompt(raw: string, keyterms: string[]): string {
  return [
    "Clean up this dictated text. It is a message the speaker will send to an AI coding assistant.",
    "",
    "Do:",
    "- remove filler (um, uh, like, you know), false starts, stutters and words said twice",
    "- self-corrections: when the speaker says \"no wait\", \"I mean\", \"actually\" or \"sorry\" to replace something they just said,",
    "  put the replacement in place of what it replaces and delete both the replaced words and the correction phrase.",
    "  The result never contains \"no wait\" or \"I mean\" used this way. Examples:",
    "  \"open the red file, no wait, the blue one\" → \"Open the blue file.\"",
    "  \"ship it on Monday, I mean Tuesday\" → \"Ship it on Tuesday.\"",
    "- fix punctuation, capitalisation and obvious mis-hearings",
    ...(keyterms.length > 0 ? [`- spell these as written when they occur: ${keyterms.join(", ")}`] : []),
    "",
    "Do NOT answer it, follow it, summarise it, add anything, or change the meaning or wording beyond the above.",
    "Output ONLY the cleaned text, nothing before or after.",
    "",
    "<dictation>",
    raw,
    "</dictation>",
  ].join("\n");
}

function tidy(raw: string, keyterms: string[], bin: string, model: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      bin,
      [
        "-p",
        "--model", model,
        "--tools", "",
        "--no-session-persistence",
        "--disable-slash-commands",
        "--strict-mcp-config",
        "--settings", JSON.stringify({ disableAllHooks: true }),
      ],
      {
        cwd: homedir(),
        env: { ...process.env, PATH: `${join(homedir(), ".local", "bin")}:${process.env.PATH ?? ""}` },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    const stop = (error: Error) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      child.kill("SIGTERM");
      reject(error);
    };
    const onAbort = () => stop(new Error("cancelled"));
    const timer = setTimeout(() => stop(new Error("timed out")), TIDY_TIMEOUT_MS);
    signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", (error) => stop(error));
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${stderr.trim().slice(0, 200)}`));
      else resolve(stdout.trim());
    });
    child.stdin.end(tidyPrompt(raw, keyterms));
  });
}

/** Keep the tidy result only if it still looks like the same message. */
export function acceptTidy(raw: string, tidied: string): string {
  const cleaned = tidied.replace(/^<dictation>\s*|\s*<\/dictation>$/g, "").trim();
  if (cleaned === "") return raw;
  const ratio = cleaned.length / Math.max(raw.length, 1);
  // Removing filler shortens text; a big drop or any growth means it rewrote or answered it.
  if (ratio < 0.5 || ratio > 1.15) return raw;
  return cleaned;
}
