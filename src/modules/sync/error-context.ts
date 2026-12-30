import dayjs from "dayjs";
import fs from "fs";
import path from "path";
import type { Page } from "playwright";
import { logger } from "../logger.js";

const { ERROR_LOG_DIR } = process.env;

/**
 * エラー発生時のコンテキスト情報（スクリーンショット・HTML・メタデータ）を ERROR_LOG_DIR に保存する
 *
 * 保存自体が失敗しても例外は投げず、元のエラーの処理を優先する。
 *
 * @param page Playwrightのページオブジェクト
 * @param error 発生したエラー
 * @param context コンテキスト情報（戦略タイプ・アカウント名）
 */
export async function captureErrorContext(
  page: Page | null,
  error: Error,
  context: { strategyType?: string; accountName?: string },
): Promise<void> {
  try {
    // ERROR_LOG_DIR が未設定の場合はスキップ
    if (!ERROR_LOG_DIR) {
      logger.warn(
        "ERROR_LOG_DIR が設定されていないため、エラーコンテキストのキャプチャをスキップします。",
      );
      return;
    }

    // ページがnullの場合はメタデータのみ保存
    if (!page) {
      logger.warn(
        "ページオブジェクトが取得できないため、スクリーンショットとHTMLのキャプチャをスキップします。",
      );
    }

    // ディレクトリ名はタイムスタンプのみ
    const timestamp = dayjs().format("YYYYMMDD-HHmmss");
    const errorLogDir = path.join(ERROR_LOG_DIR, timestamp);
    fs.mkdirSync(errorLogDir, { recursive: true });

    const metadata = {
      timestamp: dayjs().toISOString(),
      url: page ? page.url() : "N/A",
      strategyType: context.strategyType || "N/A",
      accountName: context.accountName || "N/A",
      error: {
        message: error.message,
        stack: error.stack,
      },
    };
    fs.writeFileSync(path.join(errorLogDir, "metadata.json"), JSON.stringify(metadata, null, 2), {
      encoding: "utf-8",
    });

    if (page) {
      await page.screenshot({
        path: path.join(errorLogDir, "screenshot.png"),
        fullPage: true,
      });
      const html = await page.content();
      fs.writeFileSync(path.join(errorLogDir, "page.html"), html, { encoding: "utf-8" });
    }

    logger.info(`エラーコンテキストを保存しました: ${errorLogDir}`);
  } catch (captureError) {
    // エラーキャプチャ自体が失敗しても元のエラーを優先
    logger.error(captureError, "エラーコンテキストのキャプチャ中にエラーが発生しました。");
  }
}
