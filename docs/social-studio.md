# ProHouse Social Studio

Staff open `/operations/social/` and sign in with the existing Rental Portal admin password. Drafts and plans are shared by authorised ProHouse admins. Times are entered and displayed in Australia/Sydney, with UTC stored in D1. A plan is a calendar entry. Stage 1 has no publishing jobs or social OAuth flows.

## Preview and deployment

- Use the existing Workers Builds PR preview workflow. Preview uses the repository's existing preview Rental Portal database for admin accounts and sessions.
- Cloudflare account owners must enable R2 in the Dashboard. Create the private bucket `prohouse-social-studio-preview` for the PR preview. Keep its public access disabled. The matching preview D1 database is configured under `previews`.
- Apply `schema/social-studio.sql` to the preview database before testing. Check that a preview admin account exists or use the existing Rental Portal password setup on the preview host.
- After production approval, create the separate private production R2 bucket and D1 database named `prohouse-social-studio`, record the production D1 ID in Wrangler configuration and apply the schema before deploying. Keep preview and production resources separate.
- For local testing, run Wrangler 4.135 or later with no remote bindings enabled for D1 or R2. Apply `schema/rental-v2.sql` to the local `LONGSTAY_DB` and `schema/social-studio.sql` to the local `SOCIAL_DB` using `wrangler d1 execute <binding> --local --file=<schema>`. Use a local test admin account.

Media is served only through the admin-authorised API, with a 25 MiB size limit and file signature checks. Upload replacement uses a private object key and a revision check. If storage reports a cleanup failure or an ambiguous metadata write, check for unreferenced objects by comparing R2 keys against `social_posts.media_key` before removing them from the relevant environment.

## Platform setup blockers

- Facebook needs a Meta developer app ID and secret, OAuth redirect configuration, the ProHouse Page ID and an authorised Page access token with Page publishing permissions such as `pages_manage_posts`. Request Advanced Access/App Review where required for the chosen account and app access model.
- Instagram needs an authorised professional account and a publishing token. For Facebook Login, link the professional account to the Page and request `instagram_content_publish`. For Instagram Login, configure that product and request `instagram_business_content_publish`. Confirm App Review requirements for the selected flow.
- TikTok Direct Post needs a developer app with client key and secret, approved `video.publish` scope, creator authorisation and a Direct Post audit for public visibility. TikTok's guidelines exclude internal upload utilities for accounts managed by the team. Confirm eligibility before planning a Direct Post integration for ProHouse.

[Meta app access](https://developers.facebook.com/docs/development/release/tech-providers/) · [TikTok Direct Post setup](https://developers.tiktok.com/docs/en/content-posting-api-get-started/) · [TikTok intended use](https://developers.tiktok.com/doc/content-sharing-guidelines/)
