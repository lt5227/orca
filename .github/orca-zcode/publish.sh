#!/usr/bin/env bash
set -euo pipefail

repo=lt5227/orca
branch=refs/heads/orca-stackstone
tag="v$VERSION"
file="Orca-Stackstone-$VERSION-arm64.dmg"
artifact="../artifacts/$file"
[[ "$GITHUB_REPOSITORY" == "$repo" && "$GITHUB_REF" == refs/heads/main ]]
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+-stackstone\.[1-9][0-9]*$ ]]
[[ "$(git rev-parse HEAD)" == "$BUILT_COMMIT" ]]
[[ -s "$artifact" && -f "$artifact" && ! -L "$artifact" && ! -L "$artifact.sha256" ]]
digest="$(sha256sum "$artifact" | cut -d' ' -f1)"
[[ "$(cat "$artifact.sha256")" == "$digest  $file" ]]
[[ "$(git ls-remote --exit-code origin "$branch" | cut -f1)" == "$ORIGINAL_HEAD" ]] || {
  echo 'The development branch advanced during the build. Run again on the new head.' >&2
  exit 1
}

# Do not force a ref or overwrite an existing public asset.
git push --atomic origin "HEAD:$branch" "HEAD:refs/tags/$tag"
gh release create "$tag" "$artifact" "$artifact.sha256" --repo "$repo" --verify-tag --latest \
  --title "Orca-Stackstone $VERSION" \
  --notes "Apple Silicon 增强版，基于 [Orca $STABLE_TAG](https://github.com/stablyai/orca/releases/tag/$STABLE_TAG)。

包含 ZCode 原生聊天、多级会话分组、独立工作区与合并检查。使用本机临时签名，未经 Apple 公证。退出旧版后打开 DMG，将 Orca-Stackstone.app 拖入「应用程序」。官方 Orca.app 可保留。

从 Orca-ZCode.app 升级时，请手动下载安装一次。新旧增强版共用数据目录，请勿同时运行。确认新版正常后，可移除旧版应用，保留数据目录。

SHA-256  \`$digest\`"
gh release view "$tag" --repo "$repo" --json assets,isDraft,isPrerelease,url \
  --jq 'select(.isDraft == false and .isPrerelease == false) | .url, (.assets[].name)' > "$RUNNER_TEMP/release-assets"
grep -Fx "$file" "$RUNNER_TEMP/release-assets"
grep -Fx "$file.sha256" "$RUNNER_TEMP/release-assets"
head -1 "$RUNNER_TEMP/release-assets" >> "$GITHUB_STEP_SUMMARY"
