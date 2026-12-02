import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { assertNoNativeModules } from "./build-mcpb.js";

it("하위 의존성에 .node 파일이 있으면 패키징을 거부한다", () => {
  const modules = mkdtempSync(join(tmpdir(), "mcpb-deps-"));
  try {
    const prebuilds = join(modules, "parent", "node_modules", "child", "prebuilds");
    mkdirSync(prebuilds, { recursive: true });
    writeFileSync(join(prebuilds, "index.js"), "");
    expect(() => assertNoNativeModules(modules)).not.toThrow();

    writeFileSync(join(prebuilds, "binding.node"), "");
    expect(() => assertNoNativeModules(modules)).toThrow("binding.node");
  } finally {
    rmSync(modules, { recursive: true, force: true });
  }
});
