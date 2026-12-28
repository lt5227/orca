# Orca Stackstone updates and macOS releases

Develop on [orca-stackstone](https://github.com/lt5227/orca/tree/orca-stackstone). Production runs use the controllers on the fork’s default branch `main`. They read the remote product tip and its upstream pin in `config/orca-zcode-upstream.json`. Local commits must be pushed separately. Follow the [fork guide](../fork/README.md) for maintenance and upstream PRs.

## Stable updates on Linux

[Stable sync](https://github.com/lt5227/orca/actions/workflows/orca-stackstone-sync.yml) checks at 02:23 and 14:23 UTC. It picks the newest published stable desktop release matching `vX.Y.Z`, ignoring drafts and prereleases. Without a newer release it stops after planning. Manual runs on `main` default to a dry run. Clear `dry_run` to allow the same update as a scheduled run.

To preview controller changes on a `chore/*` branch, manually dispatch with `dry_run=true`. Only `main` can advance the product branch. If a rebuilt product lacks a pin, sync looks up the official tag matching its package version and requires the tag commit to be an ancestor of the exact product tip. The candidate records the new pin. Packaging still requires a pin.

A read-only Ubuntu job verifies both tag commits and performs a three-way merge, preserving the fork’s workflows and controllers. Conflicts stop the run and appear in its summary. A clean merge proceeds to type checks, tests added or modified by the fork, session regressions and changed-code checks. A separate writer recreates the commit without running product code, compares it with the tested SHA and checks the original remote tip before a fast-forward push to `orca-stackstone`. Sync creates no tags or packages.

## Manual macOS releases

Keep [macOS packaging](https://github.com/lt5227/orca/actions/workflows/orca-zcode-release.yml) disabled until the owner requests a build. Once enabled, run it manually on `main`. It builds the pinned product commit and verifies the upstream arm64 image, packaged template, ad-hoc signature, version and disk image. The Ubuntu publisher checks the artifact digest, built commit and remote tip before pushing only the new tag and publishing the DMG. Each version starts at `X.Y.Z-stackstone.1`. Select `rebuild` to increment the revision even if the source is unchanged.

## Recovery

On a conflict, inspect the merge step in **verify**. Resolve against the exact new stable tag, update the pin and package version together, preserve the fork workflows and validate before pushing. If the branch moved, start a fresh run on `main`. For transient runner or network errors, use **Re-run failed jobs**. If publishing stopped after pushing a tag, check the tag SHA and release draft before retrying. Never replace a public DMG in place.

[Actions notification settings](https://github.com/settings/notifications) apply across the account. Check workflow status in GitHub if schedules stop. Only the Linux sync requires scheduling.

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
