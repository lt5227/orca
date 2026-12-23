#!/usr/bin/env bash
set -euo pipefail

repo=lt5227/orca
branch=refs/heads/orca-stackstone
tag="v$VERSION"
file="Orca-ZCode-$VERSION-arm64.dmg"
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
  --title "Orca-ZCode $VERSION" \
  --notes "Apple Silicon 增强版，基于 [Orca $STABLE_TAG](https://github.com/stablyai/orca/releases/tag/$STABLE_TAG)。

包含 ZCode 原生聊天、多级会话分组、独立工作区与合并检查。使用本机临时签名，未经 Apple 公证。下载 DMG 后退出旧版，只替换应用程序中的 Orca-ZCode.app。官方 Orca.app 可保留。

如果当前版本号含有 \`-zcode.\`，请手动下载安装一次。安装后，应用会按更新设置检查后续的 \`-stackstone.\` 版本。

SHA-256  \`$digest\`"
gh release view "$tag" --repo "$repo" --json assets,isDraft,isPrerelease,url \
  --jq 'select(.isDraft == false and .isPrerelease == false) | .url, (.assets[].name)' > "$RUNNER_TEMP/release-assets"
grep -Fx "$file" "$RUNNER_TEMP/release-assets"
grep -Fx "$file.sha256" "$RUNNER_TEMP/release-assets"
head -1 "$RUNNER_TEMP/release-assets" >> "$GITHUB_STEP_SUMMARY"
