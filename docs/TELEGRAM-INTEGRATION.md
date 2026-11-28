# Telegram integration notes — design stub only

> **Not implemented or configured.** Older notes proposed a production webhook URL and instructions to register a Telegram bot using a token-bearing Bot API call. Those operational steps are removed. No bot, Telegram account, webhook, credential, production domain, or server configuration was accessed or changed during this review.

There is no verified Telegram integration, bot token, admin chat allowlist, webhook registration, or production endpoint in this repository review. Do not create a bot, publish a webhook, or configure a token based on an earlier copy of this document.

A future implementation requires explicit owner approval, a reviewed threat model, constant-time webhook-secret validation, an allowlist for privileged chat identities, replay/abuse controls, secret-manager storage, and tests with a non-production bot and isolated data. Never put a bot token or webhook secret in a URL, shell history, repository, logs, or chat.

No integration or external service was contacted for this document.
