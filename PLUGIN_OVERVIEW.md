```
 (\(\      .-.   )))  "um, check the staging deploy, no wait, the prod one"
 ( o.o)~~~( o )                         |
 o_(")(")  '-'                          v
                       "Check the production deploy."
```

## What you get

Better Voice adds ElevenLabs Scribe as a voice service for bb's microphone, so dictation in the web app, desktop app and iOS app goes through Scribe.

- **A word list** of product names, people and codenames, sent to Scribe as key terms so they are spelled right. bb's own vocabulary hints are added too.
- **An optional tidy-up pass** with Claude that removes filler, stutters and repeated words, applies self-corrections such as "no wait, the production one", and fixes punctuation. It does not answer or reword your message. If its result looks like a rewrite, or it fails, you get Scribe's text unchanged. Clips under six words skip it.

In testing, a 10-second clip took about half a second in Scribe and 1.5 to 2 seconds in the tidy-up.

## Set up

Paste your ElevenLabs API key in Settings, Plugins, Better Voice. bb stores it as a secret on your machine. Then choose ElevenLabs Scribe under Settings, AI services, Voice input.

## Costs and requirements

- **An ElevenLabs account and API key with speech-to-text access.** Scribe is billed per minute of audio, and key terms add 20 percent. The plugin sends at most 100 key terms, which avoids ElevenLabs' 20-second minimum charge per clip.
- **Claude Code** installed and signed in on the machine that runs bb, for the tidy-up. Each clip is one short request on your Claude account, Sonnet by default. Turn the tidy-up off to use Scribe alone.
