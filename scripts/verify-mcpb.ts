import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { McpbManifestSchema } from "@anthropic-ai/mcpb/schemas/0.2";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { DEFAULT_INHERITED_ENV_VARS, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { bundlePath, runMcpb } from "./build-mcpb.js";

async function main(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "korea-public-data-mcpb-"));
  const client = new Client({ name: "verify-mcpb", version: "1.0.0" });
  try {
    runMcpb("unpack", bundlePath, directory);
    const manifest = McpbManifestSchema.parse(JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8")));
    const { command, args } = manifest.server.mcp_config;
    assert.equal(command, "node");
    assert.deepEqual(args, ["${__dirname}/server/index.js"]);
    assert.equal(manifest.server.entry_point, "server/index.js");

    // SDK의 기본 상속 변수와 Node가 전파하는 커버리지 변수를 spawn 환경에서 제외한다.
    const inherited = [...DEFAULT_INHERITED_ENV_VARS, "NODE_V8_COVERAGE"];
    const env = Object.fromEntries(inherited.map((name) => [name, undefined]));
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [join(directory, manifest.server.entry_point)],
      cwd: directory,
      env: { ...env, PATH: process.env.PATH ?? "" },
    }));

    const { tools } = await client.listTools();
    const toolNames = tools.map((tool) => tool.name);
    assert(toolNames.includes("pension_calculator"), "pension_calculator 도구가 없습니다.");
    console.log(`MCP tools/list: ${toolNames.join(", ")}`);

    const result = await client.callTool({
      name: "pension_calculator",
      arguments: {
        action: "compare",
        gender: "M",
        age: 40,
        premium_10k: 30,
        payment_period: 10,
        pension_start_age: 65,
      },
    });
    const summary = Array.isArray(result.content)
      ? result.content.map((item) => item.type === "text" ? item.text : "").join("\n")
      : "";
    assert(!result.isError, summary);
    console.log(summary);

    // 순위표에서 실제 월연금이 양수인 보험사를 센다.
    const insurers = new Set<string>();
    for (const [, insurer, amount] of summary.matchAll(/^\| \d+ \| ([^|]+) \|.*\| \*\*([\d,]+)원\*\* \|$/gm)) {
      if (Number(amount.replaceAll(",", "")) > 0) insurers.add(insurer);
    }
    assert.deepEqual(insurers, new Set(["iM라이프", "KDB생명", "IBK연금"]), "보험사 3곳의 월연금이 필요합니다.");
    console.log(`verify:mcpb: OK (보험사 ${insurers.size}곳)`);
  } finally {
    try {
      await client.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
