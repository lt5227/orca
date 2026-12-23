# Orca Stackstone macOS releases

Base all product development on [`orca-stackstone`](https://github.com/lt5227/orca/tree/orca-stackstone). The release planner reads its remote tip. The publisher advances that branch and tags the exact commit used for the DMG. The pinned upstream release is stored in `config/orca-zcode-upstream.json` on `orca-stackstone`.

The default branch `main` of `lt5227/orca` runs the scheduled workflow and its controller in `.github/orca-zcode`. Keep both copies of the controller in sync when changing automation. For a fresh checkout, use `git clone --branch orca-stackstone https://github.com/lt5227/orca.git`.

## Release cycle

The workflow checks for stable desktop tags at 02:23 and 14:23 UTC and on changes to the controller on main. Use **Actions → Orca Stackstone macOS → Run workflow** on main to check immediately. Select **rebuild** to increment the revision even if the source is unchanged. Each upstream release starts at `X.Y.Z-stackstone.1`. Further builds of the same release increment the numeric suffix. Each successful tag points to the checkout used for the build.

The planner skips drafts, prereleases and non-desktop tags. The macOS job applies the fork diff against its pinned base, checks types and version selection, builds desktop and mobile assets, compiles Bun and the arm64 remote service, and verifies the signed upstream image before copying other targets' native files. It validates the packaged template, ad-hoc signature, app version and disk image. The Ubuntu publisher reproduces the commit in a clean checkout and verifies the digest and original branch tip before pushing and publishing. Only that job can write to the fork. No Apple certificate or personal access token is needed.

## Notifications and recovery

In [GitHub notification settings](https://github.com/settings/notifications), under **System → Actions**, select **Email** and **Failed workflows only**. This preference applies across the account. After a workflow is re-enabled, [GitHub sends scheduled run notifications](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs) to the account that re-enabled it. A queued job has no failure result yet. Check the [release runs](https://github.com/lt5227/orca/actions/workflows/orca-zcode-release.yml) for the current stage.

For a temporary runner or network failure, use **Re-run failed jobs** after the run fails. The first build attempt uses macOS 26 on Apple Silicon and retries use macOS 15 on Apple Silicon. For a source or build error, push the fix to `orca-stackstone` and start a fresh run on `main` so the planner picks up the new commit.

A conflict stops publication. Open **build → Apply fork changes to the stable tag** to find the conflicting files. Resolve them against the exact new stable tag, update the pin and package version together, and preserve the fork's workflow files. Validate the resolution before advancing `orca-stackstone`. If a run stopped after pushing a tag, check its SHA and any release draft before retrying. Never replace a public DMG in place. If GitHub pauses scheduled runs, re-enable the workflow in Actions.

## Local builds

On an Apple Silicon Mac with the repository toolchain installed, run these commands from `orca-stackstone`.

```bash
export ORCA_BACKGROUND_LAUNCH=1
bash .github/scripts/install-desktop-dependencies.sh
(cd mobile && pnpm install --frozen-lockfile)
bash config/scripts/desktop-distribution/macos/build-orca-zcode.sh
```

Set `ORCA_LOCAL_BUILD_VERSION` to override the default revision. To reuse a downloaded official arm64 image, supply `ORCA_ZCODE_BASE_DMG` and its GitHub SHA-256 digest in `ORCA_ZCODE_BASE_SHA256`. The resulting DMG and checksum are in `dist/`.

Download `Orca-Stackstone-<version>-arm64.dmg` from [Releases](https://github.com/lt5227/orca/releases/latest) and drag `Orca-Stackstone.app` into Applications. Builds are ad-hoc signed and are not notarized.

For the first upgrade from `Orca-ZCode.app`, quit the old app and install manually. Both builds share the same bundle identifier and `~/Library/Application Support/Orca-ZCode` profile. Run only one at a time. After verifying the upgrade, you can remove the old app bundle. Keep the profile directory and any separate official `Orca.app`.

The client checks this fork on startup and daily while automatic checks are enabled. Manual checks use the existing update menu. Clicking **Download DMG** opens the release asset in the system browser.
