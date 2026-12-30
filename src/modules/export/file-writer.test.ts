import dayjs from "dayjs";
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountConfig } from "../config.js";
import { BalanceFileWriter } from "./file-writer.js";
import { createBalanceSnapshot } from "./snapshot.js";

vi.mock("../logger.js");

function account(name: string): AccountConfig {
  return { name, enabled: true, matsui: { type: "fund", accountName: name } };
}

describe("BalanceFileWriter", () => {
  let outputDir: string;

  beforeEach(() => {
    outputDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "balance-")), "out");
  });

  afterEach(() => {
    fs.rmSync(path.dirname(outputDir), { recursive: true, force: true });
  });

  it("出力先がなければ作成し、最新と JSONL を書き込む", () => {
    const snapshot = createBalanceSnapshot(
      [
        { account: account("NISA"), amount: 1000 },
        { account: account("特定"), amount: 2000 },
      ],
      dayjs("2026-12-30T09:00:00+09:00"),
      "id-1",
    );

    new BalanceFileWriter(outputDir).write(snapshot);

    const latest = JSON.parse(fs.readFileSync(path.join(outputDir, "latest.json"), "utf-8"));
    expect(latest).toEqual(snapshot);
    expect(fs.existsSync(path.join(outputDir, "latest.json.tmp"))).toBe(false);

    const jsonl = fs.readFileSync(path.join(outputDir, "history.jsonl"), "utf-8");
    expect(
      jsonl
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toEqual([snapshot]);
  });

  it("2 回目以降は履歴に追記し、最新を置き換える", () => {
    const writer = new BalanceFileWriter(outputDir);
    const first = createBalanceSnapshot(
      [{ account: account("NISA"), amount: 1000 }],
      dayjs("2026-12-29T09:00:00+09:00"),
      "id-1",
    );
    const second = createBalanceSnapshot(
      [{ account: account("NISA"), amount: 1500 }],
      dayjs("2026-12-30T09:00:00+09:00"),
      "id-2",
    );

    writer.write(first);
    writer.write(second);

    const latest = JSON.parse(fs.readFileSync(path.join(outputDir, "latest.json"), "utf-8"));
    expect(latest.id).toBe("id-2");

    const jsonl = fs.readFileSync(path.join(outputDir, "history.jsonl"), "utf-8");
    expect(jsonl.trimEnd().split("\n")).toHaveLength(2);
  });
});
