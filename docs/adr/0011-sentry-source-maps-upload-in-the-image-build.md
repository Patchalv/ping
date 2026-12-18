# Source maps go to Sentry from the image build

**Status:** accepted

Sentry events carried no release, and their stack traces pointed at minified SPA code and at lines in the server's `dist/index.js` ([#144](https://github.com/sparklanguages/ping/issues/144)). Reading them needs source maps in Sentry. The image builds on Fly's remote builder (`fly deploy --remote-only`), so the maps exist only inside that build, and the upload has two possible homes: the Docker build itself, or an Actions job that builds the image, uploads the maps and pushes the image to Fly's registry.

## Decision

- **The Docker build stage uploads the maps.** The deploy workflows pass a Sentry token to `fly deploy` as a build secret (`--build-secret SENTRY_AUTH_TOKEN=…`), with the commit and the Sentry organisation as build arguments. After `pnpm build`, the Dockerfile runs `sentry sourcemap inject` to add debug IDs to the built JavaScript, then `sentry sourcemap upload` for the release, on `apps/web/dist` and `apps/server/dist`.
- **Every map is deleted in the same step**, uploaded or not, so none reaches the image. The server also answers 404 for any path ending in `.map`, because its SPA fallback would otherwise answer 200 with `index.html`, and a local `pnpm build` keeps the maps in `dist`.
- **No token, no upload.** PR CI, local `docker build` and any deploy before the token exists build the same image without uploading. With a token, a failed upload fails the build, so a deploy never silently loses its maps.
- **The release is the commit.** The server reads it from `FLY_IMAGE_REF`, which ends in the `--image-label` both workflows already pass, and gives it to the SPA in a `sentry-release` meta tag. The upload tags the maps with the same commit. Sentry matches maps to events by debug ID, so the release only groups them.
- **Hidden maps.** Vite builds with `sourcemap: 'hidden'` and esbuild with `sourcemap: 'external'`: no `sourceMappingURL` comment points a browser or Node at them.
- **Node keeps running without `--enable-source-maps`.** Sentry applies the maps on its side, and the flag costs memory a 256 MB Machine doesn't have.
- **The token** is a Sentry organisation token, which can only upload source maps and manage releases (scope `org:ci`). It lives only in the `staging` and `production` GitHub environments, which only `master` can deploy from. [The deploy runbook](../deploy-runbook.md#sentry-source-maps) says how to create and rotate it.

## Consequences

- **The deploy flow doesn't change shape.** Both workflows still run one `fly deploy`; they add a build secret and two build arguments. Promote rebuilds the image for prod, as before, and uploads the same maps again. The builds are deterministic and debug IDs come from file contents, so the second upload matches the first.
- **The token reaches Fly's remote builder.** A build secret is mounted only for the one `RUN` step, and it stays out of the image and its layer cache, but Fly's builder sees it while it builds. The token can only upload maps and create releases, so a leak costs little, and rotating it is one Sentry page and two GitHub secrets.
- **The `sentry` CLI is a pinned root devDependency** (the JavaScript CLI from `getsentry/toolkit`, with no install script). Telemetry is off in the build.
- **Maps for the SPA and the server go to the one Sentry project**, `ping`, like their events.

## Considered options

- **An Actions job that builds the image, uploads the maps and pushes to Fly's registry**: rejected. It moves the image build from Fly's builder to the runner, adds registry authentication and `fly deploy --image`, and changes both workflows more, for one gain: the token never leaves GitHub. An `org:ci` token is low-value enough that keeping the deploy flow as it is wins.
- **Sentry's Vite and esbuild plugins**, which upload during `vite build` and `esbuild`: rejected. They would run on every build, need the token in the general build environment, and the server bundle and the SPA would each need their own setup. One CLI step after the build covers both.
- **Public maps, fetched by Sentry from the site**: rejected. They would hand anyone Ping's source, and Sentry would need to reach staging and prod.
