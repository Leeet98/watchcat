#!/bin/bash
# 生成/打开今天的开发日志模板
# 用法: bash scripts/devlog.sh
cd "$(dirname "$0")/.." || exit 1
DATE=$(date +%F)
FILE="dev-log/${DATE}.md"
if [ ! -f "$FILE" ]; then
  cat > "$FILE" <<EOF
# 开发日志 ${DATE}

## 已完成

（暂无）

## 待办

- 对照 docs/04-执行步骤.md 的当前里程碑继续开发
EOF
  # 追加目录索引
  if ! grep -q "\[${DATE}.md\]" dev-log/README.md; then
    sed -i '' "s|^- |&|; s|^## 目录|## 目录\n- [${DATE}.md](${DATE}.md)|" dev-log/README.md
  fi
  echo "已创建 $FILE"
else
  echo "已存在 $FILE"
fi
