import dayjs from "dayjs";
import { randomUUID } from "node:crypto";
import type { StrategyType } from "../config.js";
import type { AccountBalance } from "../sync/balance-fetcher.js";

/** スナップショットの CloudEvents の type（形式を変える場合は末尾の版を上げる） */
export const BALANCE_SNAPSHOT_TYPE = "io.github.na3shkw.matsui.balance.snapshot.v1";

/** スナップショットの CloudEvents の source */
export const BALANCE_SNAPSHOT_SOURCE = "https://github.com/na3shkw/zaim-matsui-auto-sync";

/**
 * スナップショットに含める口座ごとの評価額
 */
export interface BalanceSnapshotAccount {
  /** config.json の accounts[].name */
  name: string;
  /** config.json の accounts[].matsui.type */
  type: StrategyType;
  /** config.json の accounts[].matsui.accountName */
  matsuiAccountName: string;
  /** 評価額（円） */
  amount: number;
  currency: "JPY";
}

/**
 * ある時点の残高のスナップショット（CloudEvents 1.0 の structured 形式）
 *
 * 前回値や差分は含めない（差分は受け取る側で計算する）。
 */
export interface BalanceSnapshot {
  specversion: "1.0";
  /** 実行ごとに一意な ID（受け取る側での重複排除に使う） */
  id: string;
  source: typeof BALANCE_SNAPSHOT_SOURCE;
  type: typeof BALANCE_SNAPSHOT_TYPE;
  /** 取得時刻（RFC 3339） */
  time: string;
  datacontenttype: "application/json";
  data: {
    accounts: BalanceSnapshotAccount[];
  };
}

/**
 * 口座ごとの評価額からスナップショットを作成する
 *
 * @param balances 口座ごとの評価額
 * @param time 取得時刻
 * @param id スナップショットの ID（省略時は UUID を生成する）
 */
export function createBalanceSnapshot(
  balances: AccountBalance[],
  time: dayjs.Dayjs = dayjs(),
  id: string = randomUUID(),
): BalanceSnapshot {
  return {
    specversion: "1.0",
    id,
    source: BALANCE_SNAPSHOT_SOURCE,
    type: BALANCE_SNAPSHOT_TYPE,
    time: time.format(),
    datacontenttype: "application/json",
    data: {
      accounts: balances.map(({ account, amount }) => ({
        name: account.name,
        type: account.matsui.type,
        matsuiAccountName: account.matsui.accountName,
        amount,
        currency: "JPY",
      })),
    },
  };
}
