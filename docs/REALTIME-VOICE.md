# Live voice (OpenAI Realtime)

Admin-only, on `/admin/alamin-ai`. Off by default. The browser sends its WebRTC offer to
`/api/v1/admin/voice-realtime`; the server calls OpenAI with `OPENAI_API_KEY`, which never reaches the browser.
Questions go to the ALAMINN agent runtime with the signed-in user's role.

Setup: set `OPENAI_API_KEY` in `.env.config`, restart, then press **Turn on**.
Rollback: press **Turn off for everyone**. It blocks new sessions and agent questions.

Cost: the daily values limit session starts, not spend. The time limit is enforced in the browser only.
Set a hard budget on the OpenAI project. Token usage is not recorded here; use the OpenAI dashboard.

Not included: public visitors, saved transcripts, automatic switch to another voice provider.
Not yet tested: a live OpenAI session, Bangla quality, interruption, mobile browsers.
