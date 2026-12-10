import { useTranslation } from "react-i18next";
import { ETHERSCAN_TOKEN_URL } from "@/lib/site";
import { useEntityName, useRichList } from "./data-context";
import { useFormatters } from "./format";
import { AddressLink } from "./primitives";

export default function StaticHoldersTable() {
  const { t } = useTranslation();
  const format = useFormatters();
  const entityName = useEntityName();
  const { groupedRows, shareOfSupply, usdValue } = useRichList();

  return (
    <div className="rl-holders">
      <p className="mb-3">
        <a className="rl-link" href={ETHERSCAN_TOKEN_URL + "#balances"}>
          {t("richList.table.view.wallets")} · Etherscan
        </a>
      </p>
      <div className="rl-table-scroll glass-card">
        <table className="rl-table">
          <caption className="sr-only">{t("richList.table.caption")}</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              {(["holder", "balance", "share", "value"] as const).map((column) => (
                <th key={column} scope="col">
                  {t(`richList.table.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groupedRows.map((row) => {
              const balance = row.type === "wallet" ? row.holder.balance : row.row.balance;
              return (
                <tr key={row.type === "wallet" ? row.holder.address : row.row.entity.id}>
                  <td>{row.rank}</td>
                  <th scope="row">
                    {row.type === "wallet" ? (
                      <AddressLink address={row.holder.address} full />
                    ) : (
                      <details>
                        <summary className="cursor-pointer">
                          {entityName(row.row.entity.id)}
                        </summary>
                        <ul className="mt-2 space-y-1">
                          {row.row.wallets
                            .filter((wallet) => wallet.balance > 0)
                            .map((wallet) => (
                              <li key={wallet.address}>
                                <AddressLink address={wallet.address} full />
                              </li>
                            ))}
                        </ul>
                      </details>
                    )}
                  </th>
                  <td>{format.integer(balance)}</td>
                  <td>{format.percent(shareOfSupply(balance))}</td>
                  <td>{format.usd(usdValue(balance))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
