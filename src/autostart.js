// 开机自启：LaunchAgent（macOS 登录项，登录后自动拉起后台服务）
// 设置页开关控制；服务端口冲突时自动安静退出（见 server.js），不会互相打架
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const LABEL = 'com.watchcat.app';
const PLIST_PATH = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const LOG_PATH = path.join(ROOT, 'data', 'server-agent.log');

function plistContent() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${path.join(ROOT, 'src', 'server.js')}</string>
  </array>
  <key>WorkingDirectory</key><string>${ROOT}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key><false/>
  </dict>
  <key>StandardOutPath</key><string>${LOG_PATH}</string>
  <key>StandardErrorPath</key><string>${LOG_PATH}</string>
</dict>
</plist>`;
}

function domain() {
  return `gui/${process.getuid()}/${LABEL}`;
}

function install() {
  fs.mkdirSync(path.dirname(PLIST_PATH), { recursive: true });
  fs.writeFileSync(PLIST_PATH, plistContent());
  try {
    execFileSync('launchctl', ['bootout', domain()], { stdio: 'ignore' });
  } catch { /* 之前未加载 */ }
  execFileSync('launchctl', ['bootstrap', `gui/${process.getuid()}`, PLIST_PATH]);
}

function uninstall() {
  try {
    execFileSync('launchctl', ['bootout', domain()], { stdio: 'ignore' });
  } catch { /* 未加载 */ }
  try {
    fs.rmSync(PLIST_PATH);
  } catch { /* 不存在 */ }
}

function isEnabled() {
  return fs.existsSync(PLIST_PATH);
}

module.exports = { install, uninstall, isEnabled, PLIST_PATH };
