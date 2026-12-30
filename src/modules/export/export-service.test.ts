import { describe, expect, it, vi } from "vitest";
import type { AccountConfig, AppConfig } from "../config.js";
import type { MatsuiBalanceFetcher } from "../sync/balance-fetcher.js";
import { BalanceExportService } from "./export-service.js";
import type { BalanceFileWriter } from "./file-writer.js";

vi.mock("../logger.js");

function account(name: string, enabled = true): AccountConfig {
  return { name, enabled, matsui: { type: "fund", accountName: name } };
}

function setup() {
  const fetcher = {
    fetch: vi.fn(async (accounts: AccountConfig[]) =>
      accounts.map((acc, i) => ({ account: acc, amount: (i + 1) * 1000 })),
    ),
  };
  const fileWriter = { write: vi.fn() };
  const service = new BalanceExportService(
    fetcher as unknown as MatsuiBalanceFetcher,
    fileWriter as unknown as BalanceFileWriter,
  );
  return { service, fetcher, fileWriter };
}

describe("BalanceExportService", () => {
  it("有効な口座だけを取得し、ファイルに書く", async () => {
    const { service, fetcher, fileWriter } = setup();
    const config: AppConfig = { accounts: [account("A"), account("B", false), account("C")] };

    await service.export(config, { dryRun: false });

    expect(fetcher.fetch).toHaveBeenCalledWith([config.accounts[0], config.accounts[2]]);
    const snapshot = fileWriter.write.mock.calls[0]![0];
    expect(snapshot.data.accounts).toEqual([
      { name: "A", type: "fund", matsuiAccountName: "A", amount: 1000, currency: "JPY" },
      { name: "C", type: "fund", matsuiAccountName: "C", amount: 2000, currency: "JPY" },
    ]);
  });

  it("ドライランではファイルに書き込まない", async () => {
    const { service, fetcher, fileWriter } = setup();

    await service.export({ accounts: [account("A")] }, { dryRun: true });

    expect(fetcher.fetch).toHaveBeenCalled();
    expect(fileWriter.write).not.toHaveBeenCalled();
  });

  it("有効な口座の name が重複している場合は取得前にエラーにする", async () => {
    const { service, fetcher } = setup();

    await expect(
      service.export({ accounts: [account("A"), account("A")] }, { dryRun: false }),
    ).rejects.toThrow("有効な口座の name が重複しています: A");
    expect(fetcher.fetch).not.toHaveBeenCalled();
  });

  it("有効な口座がない場合はエラーにする", async () => {
    const { service } = setup();

    await expect(
      service.export({ accounts: [account("A", false)] }, { dryRun: false }),
    ).rejects.toThrow("有効なアカウントが1つもありません。");
  });
});
