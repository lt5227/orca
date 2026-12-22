# Orca-ZCode macOS releases

The `main` branch of `lt5227/orca` owns the scheduled workflow and its controller in `.github/orca-zcode`. Make product changes on `feature/orca-zcode-mac`. Keep both copies of the controller in sync when changing automation. The upstream source and the fork's exact base are recorded in `config/orca-zcode-upstream.json` on the feature branch.

## Release cycle

The workflow checks for stable desktop tags at 02:23 and 14:23 UTC and on changes to the controller on main. Use **Actions → Orca-ZCode macOS → Run workflow** on main to check immediately. Select **rebuild** to increment the revision even if the source is unchanged. A new upstream release starts at `X.Y.Z-zcode.1`. Each successful tag points to the checkout used for the build.

The planner skips drafts, prereleases and non-desktop tags. The macOS job applies the fork diff against its pinned base, checks types and version selection, builds desktop and mobile assets, compiles Bun and the arm64 remote service, and verifies the signed upstream image before copying other targets' native files. It validates the packaged template, ad-hoc signature, app version and disk image. The Ubuntu publisher reproduces the commit in a clean checkout and verifies the digest and original branch tip before pushing and publishing. Only that job can write to the fork. No Apple certificate or personal access token is needed.

## Recovery

If GitHub cannot assign a macOS runner, use **Re-run failed jobs**. The first attempt uses macOS 26 on Apple Silicon and retries use macOS 15 on Apple Silicon.

A conflict stops publication. Resolve the reported files against the exact new stable tag on a development branch, update the pin and package version together, and preserve the fork's workflow files. Validate the resolution before advancing the feature branch. If a run stopped after pushing a tag, check its SHA and any release draft before retrying. Never replace a public DMG in place. If GitHub pauses scheduled runs, re-enable the workflow in Actions.

## Local builds

On an Apple Silicon Mac with the repository toolchain installed, run these commands from the feature branch.

```bash
export ORCA_BACKGROUND_LAUNCH=1
bash .github/scripts/install-desktop-dependencies.sh
(cd mobile && pnpm install --frozen-lockfile)
bash config/scripts/desktop-distribution/macos/build-orca-zcode.sh
```

Set `ORCA_LOCAL_BUILD_VERSION` to override the default revision. To reuse a downloaded official arm64 image, supply `ORCA_ZCODE_BASE_DMG` and its GitHub SHA-256 digest in `ORCA_ZCODE_BASE_SHA256`. The resulting DMG and checksum are in `dist/`.

The client checks this fork on startup and daily while automatic checks are enabled. Manual checks use the existing update menu. Clicking **Download DMG** opens the release asset in the system browser. Quit Orca-ZCode and replace only the same-named application. Builds are ad-hoc signed and are not notarized. Install a version with the fork updater once before expecting notifications.
