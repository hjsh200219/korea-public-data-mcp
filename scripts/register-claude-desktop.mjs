#!/usr/bin/env node

/**
 * Claude Desktop에 public-data-mcp 서버를 자동 등록하는 스크립트
 *
 * 기본값은 Railway 원격 연결입니다. --local은 빌드한 서버를 stdio로 연결합니다.
 *
 * 사용법:
 *   node scripts/register-claude-desktop.mjs                    # Railway 리모트 등록 (기본)
 *   node scripts/register-claude-desktop.mjs --local             # 로컬 stdio 등록
 *   node scripts/register-claude-desktop.mjs --url https://...   # 커스텀 URL
 *   node scripts/register-claude-desktop.mjs --remove            # 제거
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { resolve, dirname, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");
const SERVER_NAME = "public-data-mcp";
const DEFAULT_RAILWAY_URL = "https://public-data.up.railway.app/mcp";
const CONFIG_FILENAME = "claude_desktop_config.json";

export function getClaudeConfigPath(platform, home, appData) {
  if (platform === "win32") {
    const roaming = appData || win32.join(home, "AppData", "Roaming");
    return win32.join(roaming, "Claude", CONFIG_FILENAME);
  }
  return posix.join(home, "Library", "Application Support", "Claude", CONFIG_FILENAME);
}

const CLAUDE_CONFIG_PATH = getClaudeConfigPath(
  process.platform,
  homedir(),
  process.env.APPDATA,
);

export function buildLocalEnv(env, nodePath, platform, systemRoot = "C:\\Windows") {
  const isWindows = platform === "win32";
  const path = isWindows ? win32 : posix;
  const systemPaths = isWindows
    ? [win32.join(systemRoot, "System32"), systemRoot]
    : ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
  const localEnv = { ...env };
  const pathKey = isWindows
    ? Object.keys(localEnv).find((key) => key.toUpperCase() === "PATH")
    : "PATH";
  const extraPaths = pathKey ? (localEnv[pathKey] ?? "").split(path.delimiter) : [];
  if (pathKey) delete localEnv[pathKey];
  const paths = [path.dirname(nodePath), ...extraPaths.filter(Boolean), ...systemPaths];
  return { ...localEnv, PATH: [...new Set(paths)].join(path.delimiter) };
}

function parseEnvFile(envPath) {
  if (!existsSync(envPath)) return {};
  const content = readFileSync(envPath, "utf-8");
  const env = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    env[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
  }
  return env;
}

function loadClaudeConfig() {
  try {
    return JSON.parse(readFileSync(CLAUDE_CONFIG_PATH, "utf-8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

function saveClaudeConfig(config) {
  mkdirSync(dirname(CLAUDE_CONFIG_PATH), { recursive: true });
  writeFileSync(CLAUDE_CONFIG_PATH, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
}

function registerRemote(mcpUrl) {
  const config = loadClaudeConfig();
  if (!config.mcpServers) config.mcpServers = {};

  config.mcpServers[SERVER_NAME] = { url: mcpUrl };

  saveClaudeConfig(config);
  console.log(`\n  public-data-mcp (리모트) 등록 완료`);
  console.log(`  URL: ${mcpUrl}`);
  console.log(`  방식: 네이티브 Remote MCP (서버 재배포 시 자동 재연결)\n`);
  console.log(`  Claude Desktop을 재시작하세요.\n`);
}

function registerLocal() {
  const distPath = resolve(PROJECT_ROOT, "dist/index.js");
  if (!existsSync(distPath)) {
    console.error(`빌드 산출물이 없습니다. 먼저 npm run build를 실행하세요.`);
    process.exit(1);
  }

  const env = parseEnvFile(resolve(PROJECT_ROOT, ".env"));
  const config = loadClaudeConfig();
  if (!config.mcpServers) config.mcpServers = {};

  config.mcpServers[SERVER_NAME] = {
    command: process.execPath,
    args: ["--use-system-ca", distPath],
    env: buildLocalEnv(env, process.execPath, process.platform, process.env.SystemRoot || undefined),
  };

  saveClaudeConfig(config);
  console.log(`\n  public-data-mcp (로컬) 등록 완료`);
  if (Object.keys(env).length === 0) {
    console.log("  .env에 키가 없어 키가 필요 없는 도구(연금계산기 등)만 켜집니다.");
  } else {
    console.log(`  .env 환경변수 ${Object.keys(env).length}개 포함`);
  }
  console.log(`  Claude Desktop을 재시작하세요.\n`);
}

function remove() {
  const config = loadClaudeConfig();
  if (!config.mcpServers?.[SERVER_NAME]) {
    console.log(`\n  ${SERVER_NAME}가 등록되어 있지 않습니다.\n`);
    return;
  }
  delete config.mcpServers[SERVER_NAME];
  saveClaudeConfig(config);
  console.log(`\n  ${SERVER_NAME}가 Claude Desktop에서 제거되었습니다.`);
  console.log(`  Claude Desktop을 재시작하세요.\n`);
}

function main(args) {
  if (args.includes("--remove")) {
    remove();
  } else if (args.includes("--local")) {
    registerLocal();
  } else {
    const urlIdx = args.indexOf("--url");
    const mcpUrl = urlIdx !== -1 && args[urlIdx + 1]
      ? args[urlIdx + 1]
      : DEFAULT_RAILWAY_URL;
    registerRemote(mcpUrl);
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === import.meta.filename) {
  main(process.argv.slice(2));
}
