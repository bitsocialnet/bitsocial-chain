import { useTranslation } from "react-i18next";
import { CHART_EVENTS } from "@/lib/chart/events";
import { COMMITTED_CANDLES } from "@/lib/chart/history";
import { ExternalLink, TelegramLinks, TxLinks } from "@/rich-list/primitives";
import { useChartFormatters } from "./format";

const first = COMMITTED_CANDLES[0];
const last = COMMITTED_CANDLES[COMMITTED_CANDLES.length - 1];

function SnapshotPlot({ metric }: { metric: "price" | "mcap" }) {
  const { t } = useTranslation();
  const format = useChartFormatters();
  const amounts = COMMITTED_CANDLES.map(({ close, supply }) =>
    metric === "price" ? close : close * supply,
  );
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  const value = metric === "price" ? format.price : format.marketCap;
  const points = amounts
    .map((amount, index) => {
      const x = (index / Math.max(amounts.length - 1, 1)) * 800;
      const y = 235 - ((amount - low) / (high - low || 1)) * 220;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <figure className="mt-3">
      <svg viewBox="0 0 800 250" className="block w-full text-blue-glow" aria-hidden="true">
        <path d="M0 15H800M0 125H800M0 235H800" stroke="currentColor" opacity=".2" />
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          points={points}
        />
      </svg>
      <figcaption className="text-sm text-muted-foreground">
        {t(`chart.summary.${metric}`, {
          from: format.day(first.time),
          to: format.day(last.time),
          low: value(low),
          high: value(high),
          latest: value(amounts[amounts.length - 1]),
        })}
      </figcaption>
    </figure>
  );
}

export default function StaticPriceChart() {
  const { t } = useTranslation();
  const format = useChartFormatters();

  return (
    <section className="ch-panel" aria-label={t("chart.panelTitle")}>
      {(["price", "mcap"] as const).map((metric) => (
        <details key={metric} open={metric === "price"} className="border-b border-border py-3">
          <summary className="w-fit cursor-pointer font-display font-semibold">
            {t(`chart.controls.metrics.${metric}`)}
          </summary>
          <SnapshotPlot metric={metric} />
        </details>
      ))}
      <details className="pt-3">
        <summary className="w-fit cursor-pointer font-display font-semibold">
          {t("chart.eventList")}
        </summary>
        <ul className="mt-3 space-y-2">
          {CHART_EVENTS.map((event) => (
            <li key={event.id}>
              <details>
                <summary className="w-fit cursor-pointer">
                  <time dateTime={new Date(event.time * 1000).toISOString().slice(0, 10)}>
                    {format.day(event.time)}
                  </time>
                  {" · "}
                  {t(`${event.copyKey}.title`)}
                </summary>
                <p className="mt-2">{t(`${event.copyKey}.body`)}</p>
                <div className="ch-details-sources">
                  {event.links?.map((link) => (
                    <ExternalLink key={link.href} href={link.href} className="rl-link">
                      {t(link.labelKey)}
                    </ExternalLink>
                  ))}
                  {event.txs ? <TxLinks txs={event.txs} /> : null}
                  {event.messageIds ? <TelegramLinks messageIds={event.messageIds} /> : null}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
