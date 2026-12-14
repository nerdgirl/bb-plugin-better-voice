# Better Voice

```
                 .-.
     (\(\       ( o )   )))   "um so can you uh check the the
     ( o.o)~~~~~ '-'           staging deploy, no wait, the prod one"
     o_(")(")    |_|
                                    │  ElevenLabs Scribe
                                    │  + a quick Claude tidy-up
                                    ▼
                          "Can you check the production deploy?"
```

**Talk to your agents and get clean text.** Better Voice plugs
[ElevenLabs Scribe](https://elevenlabs.io/speech-to-text) into
[bb](https://getbb.app)'s microphone, everywhere you dictate: web, desktop and
the iOS app. It spells your project's names right, then optionally runs a quick
Claude pass that strips the ums and applies your "no wait…" corrections.

![Better Voice settings](screenshots/settings.png)

## What you get

- **Accurate transcripts** from ElevenLabs Scribe.
- **Your words, spelled right.** Add product names, people and codenames to the
  word list; they're sent to Scribe as key terms. bb's own vocabulary hints are
  added automatically.
- **Tidy-up pass (optional).** Removes filler, stutters and repeated words,
  resolves self-corrections and fixes punctuation, without answering or
  rewording your message:

  ```
  heard:  Um, so can you, uh, can you open the dashboard thread and and check
          whether the staging deploy went through, no wait, the production
          one, and then send me the screenshot.

  sent:   Can you open the dashboard thread and check whether the production
          deploy went through? And then send me the screenshot.
  ```

- **Safe fallbacks.** If the tidy-up fails or its result looks like a rewrite
  rather than a cleanup, you get Scribe's text as-is. Clips under 6 words skip it.

## Set up

1. Install the plugin (below).
2. Settings → Plugins → **Better Voice** → paste your **ElevenLabs API key**
   (elevenlabs.io → Developers → API keys, with speech-to-text access). bb
   stores it as a secret on your machine; it's never shown in the UI or sent
   anywhere except ElevenLabs.
3. Settings → **AI services** → **Voice input** → **ElevenLabs Scribe**.

![Choosing ElevenLabs Scribe for voice input](screenshots/voice-service.png)

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| ElevenLabs API key | — | Required. Stored as a bb secret. |
| Scribe model | `scribe_v2` | ElevenLabs model id. |
| Language | `en` | ISO code; empty = detect per clip. |
| Word list | — | One per line or comma-separated, up to 5 words each. |
| Tidy up with Claude | on | The cleanup pass described above. |
| Tidy-up model | `sonnet` | `haiku` is cheaper but sometimes leaves corrections in. |
| claude CLI path | *(auto)* | Found in `~/.local/bin`, Homebrew or `PATH` if empty. |

## How it works

```
  mic ──► bb ──► Better Voice ──► ElevenLabs Scribe ──► raw text
                                   (word list as key terms)
                                                            │
                              claude -p --model sonnet ◄────┘   (≈2 s)
                                         │
                                         ▼
                                 text in your message box
```

In testing, a 10-second clip took about 0.5 s in Scribe and 1.5–2 s in the
tidy-up.

## Costs and requirements

- **ElevenLabs account and API key.** Scribe is billed per minute of audio, and
  key terms add 20% to that. The plugin sends at most 100 key terms, so short
  clips aren't charged ElevenLabs' 20-second minimum.
- **Claude Code** installed and signed in on the machine that runs bb, for the
  tidy-up. Each clip is one short request on your Claude account. Turn the
  tidy-up off to use Scribe alone.

## Install

From bb's plugin marketplace, or:

```sh
bb plugin install better-voice
```

## Develop

```sh
npm install
bb plugin build
bb plugin install .
```

Everything lives in `server.ts`.

## License

MIT © nerdgirl

```
     (\(\
     ( ^o^)  ♪  la la la… perfectly transcribed
     o_(")(")
```
