import type { Position, UsStockAsset, UsStockPowerAsset } from "../../types/matsui.js";
import type { AccountConfig, MatsuiConfig, StrategyType } from "../config.js";
import { logger } from "../logger.js";
import { SessionTimeoutError } from "../matsui/errors.js";
import type { MatsuiLoginMethod } from "../matsui/login-methods/login-method.js";
import type { MatsuiScraper } from "../matsui/scraper.js";
import { StrategyFactory } from "../matsui/strategies/index.js";
import { captureErrorContext } from "./error-context.js";

/**
 * 口座ごとの現在の評価額
 */
export interface AccountBalance {
  account: AccountConfig;
  amount: number;
}

/**
 * 戦略タイプごとのスクレイピング結果
 */
export type ScrapedData = ReadonlyMap<StrategyType, unknown>;

/**
 * 松井証券にログインして、口座ごとの現在の評価額を取得する
 */
export class MatsuiBalanceFetcher {
  constructor(
    private scraper: MatsuiScraper,
    private loginMethod: MatsuiLoginMethod,
  ) {}

  /**
   * 口座ごとの現在の評価額を取得する
   *
   * @param accounts 取得対象の口座（有効な口座のみを渡す）
   * @returns 口座ごとの評価額（引数の口座と同じ順序）
   */
  async fetch(accounts: AccountConfig[]): Promise<AccountBalance[]> {
    const scraped = await this.scrape(accounts);
    return accounts.map((account) => ({ account, amount: this.extractAmount(scraped, account) }));
  }

  /**
   * 松井証券にログインし、口座の戦略タイプごとにスクレイピングを実行する
   *
   * 同じ戦略タイプの口座はスクレイピングを 1 回だけ実行して結果を共有する。
   * 後続の処理では松井証券のページを使わないため、成否にかかわらず取得の終了時にブラウザを閉じる。
   *
   * @param accounts 取得対象の口座（有効な口座のみを渡す）
   * @returns 戦略タイプごとのスクレイピング結果（extractAmount() に渡す）
   */
  async scrape(accounts: AccountConfig[]): Promise<ScrapedData> {
    await this.scraper.initialize();
    return this.scrapeAll(accounts);
  }

  /**
   * スクレイピング結果から口座の評価額を取り出す
   *
   * @param scraped scrape() の結果
   * @param account 口座の設定
   * @returns 評価額
   */
  extractAmount(scraped: ScrapedData, account: AccountConfig): number {
    const data = scraped.get(account.matsui.type);
    if (!data) {
      throw new Error(`口座種別 ${account.matsui.type} のデータが取得できませんでした。`);
    }
    return this.extractAmountFromData(data, account.matsui);
  }

  /**
   * 戦略タイプごとにスクレイピングを実行する
   *
   * @param accounts 取得対象の口座
   * @returns 戦略タイプごとのスクレイピング結果
   */
  private async scrapeAll(accounts: AccountConfig[]): Promise<ScrapedData> {
    try {
      const strategyTypes = new Set(accounts.map((account) => account.matsui.type));

      logger.info("資産評価額を取得します。");
      const scrapedDataMap = new Map<StrategyType, unknown>();

      this.scraper.setLoginMethod(this.loginMethod);
      await this.scraper.authenticate();

      for (const strategyType of strategyTypes) {
        try {
          logger.info(`戦略 ${strategyType} の処理を開始します。`);
          const strategy = StrategyFactory.create(strategyType);
          this.scraper.setStrategy(strategy);
          logger.info(`戦略 ${strategyType} のスクレイピングを開始します。`);
          let data: unknown;
          try {
            data = await this.scraper.scrape();
          } catch (scrapeError) {
            if (!(scrapeError instanceof SessionTimeoutError)) throw scrapeError;
            logger.warn(
              "セッションタイムアウトエラーを検知しました。セッションをクリアして再ログインします。",
            );
            await this.scraper.clearSession();
            await this.scraper.authenticate();
            logger.info("再ログインが完了しました。スクレイピングをリトライします。");
            data = await this.scraper.scrape();
          }
          logger.info(`戦略 ${strategyType} のスクレイピングが完了しました。`);
          scrapedDataMap.set(strategyType, data);
        } catch (error) {
          // 戦略ごとのエラーをキャプチャ
          await captureErrorContext(this.scraper.activePage, error as Error, { strategyType });
          throw error;
        }
      }

      return scrapedDataMap;
    } finally {
      await this.scraper.close();
    }
  }

  /**
   * スクレイピングデータから評価額を抽出
   *
   * @param data スクレイピングによって取得したデータ
   * @param matsuiConfig 松井証券の設定
   * @returns 評価額
   */
  private extractAmountFromData(data: unknown, matsuiConfig: MatsuiConfig): number {
    switch (matsuiConfig.type) {
      case "fund": {
        const position = data as Position;
        const value = position.details?.[matsuiConfig.accountName]?.評価額;
        if (typeof value !== "number") {
          throw new Error(`${matsuiConfig.accountName}の評価額を取得できませんでした`);
        }
        return value;
      }
      case "usstock": {
        const asset = data as UsStockAsset;
        if (typeof asset.totalAmount !== "number") {
          throw new Error(`${matsuiConfig.accountName}の評価額を取得できませんでした`);
        }
        return asset.totalAmount;
      }
      case "usstock-power": {
        const asset = data as UsStockPowerAsset;
        if (typeof asset.totalBuyingPower !== "number") {
          throw new Error(`${matsuiConfig.accountName}の現物買付余力を取得できませんでした`);
        }
        return asset.totalBuyingPower;
      }
      default:
        throw new Error(`未対応の戦略タイプです: ${matsuiConfig.type}`);
    }
  }
}
