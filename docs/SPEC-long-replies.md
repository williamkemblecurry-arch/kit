# Kit 1.6.0: no practical limit on how long Claude's replies are

The owner's words: "I don't want a limit on how long its responses are."

Work ONLY in /home/claude/kit-release. Read CLAUDE.md and DEV.md first and follow DEV.md's "Build budget" strictly. Read
only the parts of src/20-assistant.js you need (grep for asstApi, max_tokens, timeout). Do not commit or push; do not
start other agents; install nothing.

## Facts from Claude's documentation (use exactly these)
- Every model Kit offers (Sonnet 5.5, Haiku 5.5, Opus 5.5, Fable 5.2) has a maximum output of 128K tokens per request
  on the Messages API. Context window 1M tokens.
- Streaming: add `"stream": true` to the body; the reply arrives as server-sent events: `message_start`, then per block
  `content_block_start`, `content_block_delta` (text in `delta.text` when `delta.type` is `"text_delta"`),
  `content_block_stop`, then `message_delta` (carries `delta.stop_reason` and cumulative `usage.output_tokens`), then
  `message_stop`. `ping` events can appear anywhere. An `error` event can arrive mid-stream with HTTP status 200, for
  example `{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`. Unknown event types must be
  ignored. Thinking blocks may appear (`thinking_delta`); ignore them for display.
- Recovering a cut-off reply on current models: send a new request whose user message contains the partial reply and
  "Your previous response was interrupted and ended with [previous_response]. Continue from where you left off."
- Tampermonkey's GM_xmlhttpRequest: `onprogress` provides the response data received so far as `responseText`;
  `responseType: 'stream'` also exists. Use onprogress + responseText (parse only the new part each time); it is the
  simplest dependable route.

## Build
1. Every request asks for `max_tokens: 128000` and `stream: true`. Text shows in the chat as it arrives (one message
   bubble that grows; parse cards only when the reply is complete, as now).
2. A reply that stops with `stop_reason: "max_tokens"` is continued automatically with the recovery request above, up
   to 3 times, joined into one reply. Say "Continuing…" while it does.
3. A "Stop" button replaces Send while a reply is arriving; it aborts the request and keeps what arrived (marked
   "Stopped"). Stopped or partial replies are never parsed into action cards.
4. The fixed 90 second timeout becomes an idle timeout: give up when nothing has arrived for 60 seconds. Mid-stream
   error events are reported in the same plain words as today's errors.
5. Conversation memory: instead of the last 8 turns, send the whole saved chat, dropping the oldest turns only when the
   estimated size passes about 400,000 characters (and say once in the chat that older messages were left out).
6. Under each finished reply, a small grey note: how many tokens it used (from `usage.output_tokens`), for example
   "3,412 tokens". One sentence in the setup card's note: long replies use more of your API credits.
7. Keep every key rule: the key only in the Authorization header, never in a body, the page or saved data. The hand-off
   route is unchanged.
8. Help text and the manual: one sentence about long replies and the Stop button.

## Tests (about 7 new checks in test/long-replies.test.js, per the Build budget)
The test harness's GM_xmlhttpRequest stand-in must be able to deliver a scripted reply in several chunks through
`onprogress` (extend it additively). Checks: the request body has `stream: true` and `max_tokens: 128000` and the key is
only in the Authorization header; text appears before the reply finishes; a reply cut off by `max_tokens` is continued
and joined; Stop keeps the partial text and makes no cards; a mid-stream error is shown in plain words; a long chat sends
all its turns; the token note appears. Run every existing suite once at the end, updating only checks that asserted the
old body shape or the old 8-turn limit. One screenshot `long-replies.png` of a reply arriving with the Stop button.

## Also
`@version` 1.6.0 in src/00-header.txt, one plain sentence in its comment, `node build.js`, copy dist/kit.user.js over
kit.user.js. Do not commit or push.

## Final report (short)
What was built and any deviation; check counts for every suite from the final run; existing checks you changed; what
you could not verify (the real API's streaming through real Tampermonkey is untested by necessity).
