import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const staging = join(root, "build", "mcpb");
export const bundlePath = join(root, "build", "korea-public-data.mcpb");

export function runMcpb(...args: string[]): void {
  const cli = join(root, "node_modules", "@anthropic-ai", "mcpb", "dist", "cli", "cli.js");
  execFileSync(process.execPath, [cli, ...args], { stdio: "inherit" });
}

export function assertNoNativeModules(nodeModules: string): void {
  const native = readdirSync(nodeModules, { recursive: true, withFileTypes: true })
    .find((entry) => !entry.isDirectory() && entry.name.toLowerCase().endsWith(".node"));
  if (native) {
    throw new Error(`MCPB에 플랫폼별 네이티브 모듈을 포함할 수 없습니다: ${join(native.parentPath, native.name)}`);
  }
}

function main(): void {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error("npm run build:mcpb로 실행하세요.");

  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  cpSync(join(root, "dist"), join(staging, "server"), { recursive: true });
  for (const file of ["package.json", "package-lock.json", "manifest.json"]) {
    cpSync(join(root, file), join(staging, file));
  }

  execFileSync(process.execPath, [npm, "ci", "--omit=dev", "--ignore-scripts"], {
    cwd: staging,
    stdio: "inherit",
  });
  assertNoNativeModules(join(staging, "node_modules"));
  runMcpb("validate", join(staging, "manifest.json"));
  runMcpb("pack", staging, bundlePath);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  main();
}
