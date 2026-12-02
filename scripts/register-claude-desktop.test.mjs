import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildLocalEnv, getClaudeConfigPath } from "./register-claude-desktop.mjs";

const sourceScript = fileURLToPath(new URL("./register-claude-desktop.mjs", import.meta.url));

describe("Claude Desktop 설정 경로와 PATH", () => {
  it("macOS의 사용자 설정 폴더를 사용한다", () => {
    expect(getClaudeConfigPath("darwin", "/Users/example")).toBe(
      "/Users/example/Library/Application Support/Claude/claude_desktop_config.json",
    );
  });

  it("Windows의 APPDATA를 사용하고 없으면 사용자 Roaming 폴더를 사용한다", () => {
    const home = "C:\\Users\\example";
    expect(getClaudeConfigPath("win32", home, "D:\\Roaming")).toBe(
      "D:\\Roaming\\Claude\\claude_desktop_config.json",
    );
    expect(getClaudeConfigPath("win32", home)).toBe(
      "C:\\Users\\example\\AppData\\Roaming\\Claude\\claude_desktop_config.json",
    );
  });

  it("Windows PATH에 Node 디렉터리와 시스템 경로를 포함한다", () => {
    const env = buildLocalEnv(
      { Path: "D:\\tools", LAW_API_OC: "test-oc" },
      "C:\\Program Files\\nodejs\\node.exe",
      "win32",
      "D:\\Windows",
    );
    expect(env).toEqual({
      LAW_API_OC: "test-oc",
      PATH: "C:\\Program Files\\nodejs;D:\\tools;D:\\Windows\\System32;D:\\Windows",
    });
  });
});

describe("Claude Desktop 로컬 등록", () => {
  let root;
  let userHome;
  let appData;
  let configPath;
  let scriptPath;
  let entryPath;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "kpd-register-")));
    userHome = join(root, "home");
    appData = join(userHome, "AppData", "Roaming");
    configPath = process.platform === "win32"
      ? join(appData, "Claude", "claude_desktop_config.json")
      : join(userHome, "Library", "Application Support", "Claude", "claude_desktop_config.json");
    scriptPath = join(root, "scripts", "register-claude-desktop.mjs");
    entryPath = join(root, "dist", "index.js");
    mkdirSync(dirname(scriptPath));
    mkdirSync(dirname(entryPath));
    copyFileSync(sourceScript, scriptPath);
    writeFileSync(entryPath, "");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function register() {
    return spawnSync(process.execPath, [scriptPath, "--local"], {
      encoding: "utf8",
      env: { ...process.env, HOME: userHome, USERPROFILE: userHome, APPDATA: appData },
    });
  }

  it.each([undefined, "", "# 설정 없음\n"])(".env 내용이 %j이면 새 설정에 실행 경로만 등록한다", (envText) => {
    if (envText !== undefined) writeFileSync(join(root, ".env"), envText);

    const result = register();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("키가 없어 키가 필요 없는 도구(연금계산기 등)만 켜집니다");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    const entry = config.mcpServers["public-data-mcp"];
    expect(entry.command).toBe(process.execPath);
    expect(entry.args).toEqual(["--use-system-ca", entryPath]);
    expect(Object.keys(entry.env)).toEqual(["PATH"]);
    expect(entry.env.PATH.split(delimiter)[0]).toBe(dirname(process.execPath));
  });

  it("기존 설정과 .env 값을 유지하며 PATH 앞에 Node 디렉터리를 넣는다", () => {
    const existing = { mcpServers: { custom: { command: "custom-server" } }, theme: "dark" };
    const extraPath = join(root, "tools");
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, JSON.stringify(existing));
    writeFileSync(join(root, ".env"), `LAW_API_OC=test-oc\nPATH=${extraPath}\n`);

    const result = register();
    expect(result.status, result.stderr).toBe(0);
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    expect(config).toMatchObject(existing);
    const entry = config.mcpServers["public-data-mcp"];
    expect(entry.command).toBe(process.execPath);
    expect(entry.env.LAW_API_OC).toBe("test-oc");
    const paths = entry.env.PATH.split(delimiter);
    expect(paths[0]).toBe(dirname(process.execPath));
    expect(paths).toContain(extraPath);
    if (process.platform !== "win32") {
      expect(paths).toEqual(expect.arrayContaining(["/usr/bin", "/bin"]));
    }
  });
});
