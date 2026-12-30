import dayjs from "dayjs";
import type { AccountConfig, AppConfig, ZaimConfig } from "../config.js";
import { logger } from "../logger.js";
import type { MatsuiLoginMethod } from "../matsui/login-methods/login-method.js";
import type { MatsuiScraper } from "../matsui/scraper.js";
import { MatsuiBalanceFetcher } from "./balance-fetcher.js";
import { captureErrorContext } from "./error-context.js";
import type { TotalAmountRepository } from "./total-amount-repository.js";
import { RegistrationUnconfirmedError, type ZaimRegistrar } from "./zaim-registrar.js";

export interface SyncOptions {
  dryRun: boolean;
}

export interface LastTotalAmount {
  accountId: number;
  amount: number;
  updatedAt: string;
}

export class MatsuiZaimSyncService {
  private balanceFetcher: MatsuiBalanceFetcher;

  constructor(
    scraper: MatsuiScraper,
    loginMethod: MatsuiLoginMethod,
    private totalAmountRepo: TotalAmountRepository,
    private zaimRegistrar: ZaimRegistrar,
  ) {
    this.balanceFetcher = new MatsuiBalanceFetcher(scraper, loginMethod);
  }

  /**
   * 同期処理の実行
   *
   * @param config アプリケーション設定
   * @param options 同期オプション
   */
  async sync(config: AppConfig, options: SyncOptions): Promise<void> {
    const enabledAccounts = config.accounts.filter((acc) => acc.enabled);
    if (enabledAccounts.length === 0) {
      throw new Error("有効なアカウントが1つもありません。");
    }
    const missingZaim = enabledAccounts.filter((acc) => !acc.zaim);
    if (missingZaim.length > 0) {
      throw new Error(
        `Zaim に記録するには有効な口座すべてに zaim の設定が必要です: ${missingZaim.map((acc) => acc.name).join(", ")}`,
      );
    }

    try {
      const scraped = await this.balanceFetcher.scrape(enabledAccounts);

      // 前回記録時点の総額を取得
      logger.info("総額記録ファイルを取得します。");
      const lastTotalAmounts = this.totalAmountRepo.load();
      logger.info("前回同期実行後の総額を取得しました。");

      // 各アカウントを処理（zaim の設定があることは上で確認済み）
      for (const account of enabledAccounts) {
        const currentAmount = this.balanceFetcher.extractAmount(scraped, account);
        await this.processAccount(
          account,
          account.zaim!,
          currentAmount,
          lastTotalAmounts,
          options.dryRun,
        );
      }
    } finally {
      await this.zaimRegistrar.close();
    }
  }

  /**
   * 個別アカウントの処理（差分計算・Zaim記録・総額記録ファイルの更新）
   *
   * 一部の口座だけ登録に成功した状態で後続の口座が失敗しても二重登録にならないよう、
   * 登録に成功した口座ごとに総額記録ファイルを保存する。
   * 送信後に結果を確認できなかった場合（RegistrationUnconfirmedError）も、登録済みとみなして保存してからエラーを再スローする。
   *
   * @param account アカウントの設定
   * @param zaim 記録先の Zaim の設定
   * @param currentAmount 現在の評価額
   * @param lastTotalAmounts 前回記録時点の総額データ一覧
   * @param dryRun ドライランモードかどうか
   */
  private async processAccount(
    account: AccountConfig,
    zaim: ZaimConfig,
    currentAmount: number,
    lastTotalAmounts: LastTotalAmount[],
    dryRun: boolean,
  ): Promise<void> {
    const lastTotalAmountItem = lastTotalAmounts.find((item) => item.accountId === zaim.accountId);
    if (typeof lastTotalAmountItem === "undefined") {
      logger.info(
        `${account.name}の前回総額データがありません。初回実行時は前回総額を0として続行します。`,
      );
    }

    const amount = currentAmount - (lastTotalAmountItem?.amount ?? 0);
    if (amount === 0) {
      logger.info(`${account.name}は差分がないため記録をスキップします。`);
      return;
    }
    logger.info(`${account.name}の記録する金額は ${amount} 円です。`);

    // Zaimにデータを登録（ドライランの場合は、登録の直前までの処理を登録方式ごとに行う）
    try {
      await this.zaimRegistrar.registerIncome(
        {
          categoryId: zaim.categoryId,
          amount,
          date: dayjs(),
          toAccountId: zaim.accountId,
          comment: "自動同期",
        },
        { dryRun },
      );
    } catch (error) {
      await captureErrorContext(this.zaimRegistrar.activePage, error as Error, {
        accountName: account.name,
      });
      if (error instanceof RegistrationUnconfirmedError && !dryRun) {
        // 登録済みの可能性があるため、再実行で二重登録にならないよう総額データを更新する
        this.saveTotalAmount(account, zaim, currentAmount, lastTotalAmounts, lastTotalAmountItem);
        logger.error(
          `${account.name}の登録結果を確認できなかったため、登録済みとみなして総額データを更新しました。` +
            `Zaim で ${dayjs().format("YYYY-MM-DD")} の ${amount} 円の収入が登録されているか確認し、` +
            "登録されていない場合は手動で登録してください。",
        );
      }
      throw error;
    }

    if (dryRun) {
      logger.info("ドライランモードのため総額データの更新は行いません。");
      return;
    }
    logger.info(`${account.name}のZaimへの記録が完了しました。`);

    this.saveTotalAmount(account, zaim, currentAmount, lastTotalAmounts, lastTotalAmountItem);
  }

  /**
   * 口座の総額データを現在の評価額に更新し、総額記録ファイルに保存する
   *
   * @param account アカウントの設定
   * @param zaim 記録先の Zaim の設定
   * @param currentAmount 現在の評価額
   * @param lastTotalAmounts 前回記録時点の総額データ一覧（更新される）
   * @param lastTotalAmountItem 口座の前回記録時点の総額データ（ない場合は追加する）
   */
  private saveTotalAmount(
    account: AccountConfig,
    zaim: ZaimConfig,
    currentAmount: number,
    lastTotalAmounts: LastTotalAmount[],
    lastTotalAmountItem: LastTotalAmount | undefined,
  ): void {
    if (lastTotalAmountItem) {
      lastTotalAmountItem.amount = currentAmount;
      lastTotalAmountItem.updatedAt = dayjs().format();
    } else {
      lastTotalAmounts.push({
        accountId: zaim.accountId,
        amount: currentAmount,
        updatedAt: dayjs().format(),
      });
    }
    this.totalAmountRepo.save(lastTotalAmounts);
    logger.info(`${account.name}の総額データを更新しました。`);
  }
}
