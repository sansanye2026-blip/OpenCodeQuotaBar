#!/bin/zsh
set -eu
bundle_dir=${0:A:h}
config_root=${XDG_CONFIG_HOME:-"$HOME/.config"}
target="$config_root/opencode/plugins/sansanye-quota-bar"
source_file="$bundle_dir/dist/gui-experimental.cjs"
[[ -s "$source_file" ]] || { print -u2 '安装包缺少插件文件，请重新解压。'; exit 1; }
mkdir -p "$target/dist"
stage=$(mktemp -d "$target/.staging.XXXXXXXX")
trap 'rm -f "$stage/gui-experimental.cjs" "$stage/package.json"; rmdir "$stage"' EXIT
install -m 644 "$source_file" "$stage/gui-experimental.cjs"
cat > "$stage/package.json" <<'MANIFEST'
{
  "name": "sansanye-quota-bar",
  "version": "2.1.1",
  "type": "module",
  "exports": { "./gui-experimental": "./dist/gui-experimental.cjs" }
}
MANIFEST
mv -f "$stage/gui-experimental.cjs" "$target/dist/gui-experimental.cjs"
mv -f "$stage/package.json" "$target/package.json"
cmp "$source_file" "$target/dist/gui-experimental.cjs"
print 'OpenCode 额度条 2.1.1 已安装。进入本地对话，点击输入框上方的费用即可查看明细。'
