import type { AppConfig } from "../config.js";
import { logger } from "../logger.js";
import type { MatsuiBalanceFetcher } from "../sync/balance-fetcher.js";
import type { BalanceFileWriter } from "./file-writer.js";
import { createBalanceSnapshot } from "./snapshot.js";

export interface ExportOptions {
  /** true の場合、取得した残高をログに出すだけで、ファイルへの書き込みは行わない */
  dryRun: boolean;
}

/**
 * 松井証券の残高を取得し、ファイルに出力する
 */
export class BalanceExportService {
  constructor(
    private balanceFetcher: MatsuiBalanceFetcher,
    private fileWriter: BalanceFileWriter,
  ) {}

  async export(config: AppConfig, options: ExportOptions): Promise<void> {
    const enabledAccounts = config.accounts.filter((acc) => acc.enabled);
    if (enabledAccounts.length === 0) {
      throw new Error("有効なアカウントが1つもありません。");
    }
    // 出力では name で口座を見分けるため、重複を許可しない
    const names = enabledAccounts.map((acc) => acc.name);
    const duplicates = [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
    if (duplicates.length > 0) {
      throw new Error(`有効な口座の name が重複しています: ${duplicates.join(", ")}`);
    }

    const balances = await this.balanceFetcher.fetch(enabledAccounts);
    const snapshot = createBalanceSnapshot(balances);

    if (options.dryRun) {
      logger.info({ snapshot }, "ドライランモードのため、ファイルへの書き込みは行いません。");
      return;
    }

    this.fileWriter.write(snapshot);
  }
}
