import fs from "fs";
import path from "path";
import { logger } from "../logger.js";
import type { BalanceSnapshot } from "./snapshot.js";

/** 最新のスナップショット */
export const LATEST_FILE_NAME = "latest.json";
/** 全スナップショットの履歴（1 行 1 スナップショット） */
export const HISTORY_JSONL_FILE_NAME = "history.jsonl";

/**
 * スナップショットを出力先ディレクトリのファイルに書き込む
 *
 * ネットワークマウント経由で閲覧されることを想定し、latest.json は一時ファイルに書いてから置き換える。
 */
export class BalanceFileWriter {
  constructor(private outputDir: string) {}

  /**
   * 履歴（JSONL）に追記し、最新のスナップショットを置き換える
   */
  write(snapshot: BalanceSnapshot): void {
    fs.mkdirSync(this.outputDir, { recursive: true });

    fs.appendFileSync(
      path.join(this.outputDir, HISTORY_JSONL_FILE_NAME),
      JSON.stringify(snapshot) + "\n",
      { encoding: "utf-8" },
    );

    const latestPath = path.join(this.outputDir, LATEST_FILE_NAME);
    const tempPath = `${latestPath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(snapshot, null, 2) + "\n", { encoding: "utf-8" });
    fs.renameSync(tempPath, latestPath);

    logger.info(`残高を出力しました: ${this.outputDir}`);
  }
}
