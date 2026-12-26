# Bunny Stream playback

The admin full-episode video field accepts HTTPS Bunny Embed URLs:

`https://player.mediadelivery.net/embed/LIBRARY_ID/VIDEO_UUID`

The `iframe.mediadelivery.net` hostname and `/play/` links are also accepted. Query parameters (including old tokens and expiry timestamps) are discarded when saving. R2 and Mux source URLs keep their existing behavior. No database migration is required.

## Server configuration

Set these in `.env.local` for local testing and in the hosting provider's server environment before deployment:

```dotenv
BUNNY_STREAM_LIBRARY_ID=
BUNNY_STREAM_TOKEN_KEY=your_embed_view_token_authentication_key
```

Use the key from the Bunny library's Security settings for **Embed View Token Authentication**, not its management API key. Enable Embed View Token Authentication in Bunny so unsigned embed links are rejected. Never put this key in `NEXT_PUBLIC_*`, the admin form, source control, or browser code. The signing module imports `server-only`.

The server checks the current authenticated user's membership before issuing a signed embed URL. The URL expires after at least 45 minutes (or episode duration plus 30 minutes), capped at the membership expiry. Missing credentials or a library mismatch fail closed. Existing site policy still reserves full episodes for active Premium members and administrators across legacy access levels.

For nonmembers, Bunny episodes can use a separate R2 preview clip through the existing preview field. Without that clip the membership gate appears; the full Bunny video is never used as a client-limited preview. `MUX_REQUIRE_DRM_FOR_PREMIUM=true` continues to require Mux DRM and will reject Bunny, consistent with the existing policy.

## Local verification

Run `npm test` and `npm run build`. Then start locally, save a Bunny embed URL in an episode, and check playback as a guest, expired member, active member, and administrator. Confirm a signed embed is issued only to entitled viewers, unsigned embeds are rejected by Bunny, and the iframe plays successfully with your library/domain restrictions. Check an existing R2 episode and Mux episode as well.

Automated tests mock external services and do not modify production content. Actual Bunny playback requires the server credentials and an accessible video from the configured library.

Reference: [Bunny Stream security](https://bunny.net/docs/stream/security).

## Latest local verification

With server credentials loaded from `.env.local`, tested an existing Bunny episode using read-only database access: unsigned embed HTTP 403, expired signed embed HTTP 403, fresh signed embed HTTP 200 with player markup. No signing key or signed URLs were logged. This verifies embed authorization, not actual video/audio playback in a browser. All 110 automated tests and the production build passed again. Production hosting credentials and deployment remain separate from `.env.local`.
