#!/usr/bin/env node
import { Command } from "commander";
import { loadConfig } from "../modules/config.js";
import { BalanceExportService } from "../modules/export/export-service.js";
import { BalanceFileWriter } from "../modules/export/file-writer.js";
import { MatsuiScraper } from "../modules/index.js";
import { LoginMethodFactory } from "../modules/matsui/login-methods/index.js";
import { MatsuiBalanceFetcher } from "../modules/sync/balance-fetcher.js";
import { runAction } from "./run-action.js";

const { BALANCE_OUTPUT_DIR, MATSUI_LOGIN_METHOD } = process.env;

const program = new Command();

program
  .name("export-matsui-balance")
  .description("松井証券の現在の評価額を取得し、ファイルに出力する")
  .option("--pretty-log", "整形されたログを出力する", false)
  .option(
    "--dry-run",
    "ドライラン（取得した評価額をログに出力するだけで、ファイルに書き込まない）",
    false,
  )
  .action(async (options) => {
    await runAction(options.prettyLog, async () => {
      if (!BALANCE_OUTPUT_DIR) {
        throw new Error("環境変数 BALANCE_OUTPUT_DIR が設定されていません。");
      }

      const config = loadConfig();

      const scraper = new MatsuiScraper();
      const loginMethod = LoginMethodFactory.create(
        MATSUI_LOGIN_METHOD === "passkey" ? "passkey" : "password",
      );
      const exportService = new BalanceExportService(
        new MatsuiBalanceFetcher(scraper, loginMethod),
        new BalanceFileWriter(BALANCE_OUTPUT_DIR),
      );

      await exportService.export(config, { dryRun: options.dryRun });
    });
  });

program.parse();
