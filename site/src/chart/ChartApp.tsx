import { SpeedInsights } from "@vercel/speed-insights/react";
import { Trans, useTranslation } from "react-i18next";
import BackToTop from "@/components/back-to-top";
import Footer from "@/components/footer";
import Topbar, { TopbarSpacer } from "@/components/topbar";
import { COMMITTED_PRICE_HISTORY, fetchLivePriceHistory } from "@/lib/chart/live";
import { RICH_LIST_PATH } from "@/lib/site";
import { useStaticPage } from "@/lib/static-page";
import { useHashScroll } from "@/lib/use-hash-scroll";
import { useAwaitingLive, useLiveData } from "@/lib/use-live-data";
import PolygonMeshBackground from "@/PolygonMeshBackground";
import ChartMethod from "./ChartMethod";
import ChartStatus from "./ChartStatus";
import PriceChart from "./PriceChart";
import StaticPriceChart from "./StaticPriceChart";

/** The longest the chart stays a skeleton while live candles load; then it shows the snapshot. */
const LIVE_WAIT_MS = 5000;

export default function ChartApp() {
  useHashScroll();
  const { t } = useTranslation();
  const staticPage = useStaticPage();
  const { data: history, status } = useLiveData(
    COMMITTED_PRICE_HISTORY,
    fetchLivePriceHistory,
    "GeckoTerminal",
  );
  const awaitingLive = useAwaitingLive(status, LIVE_WAIT_MS);

  return (
    // Shares the rich list's reading-page system; `ch-page` adds the chart's own surfaces.
    <div className="shell rl-page ch-page">
      <PolygonMeshBackground />
      <Topbar page="chart" />
      <TopbarSpacer />

      <main className="shell-main">
        <div className="content-panel">
          <header className="rl-hero">
            <div className="rl-hero-intro">
              <h1 className="section-title">{t("chart.hero.title")}</h1>
              <p className="rl-lead">
                {staticPage ? (
                  <>
                    {t("chart.meta.description")}{" "}
                    <a className="rl-link" href={`${RICH_LIST_PATH}#history`}>
                      {t("richList.jump.history")}
                    </a>
                  </>
                ) : (
                  <Trans
                    i18nKey="chart.hero.lead"
                    components={{
                      historyLink: <a className="rl-link" href={`${RICH_LIST_PATH}#history`} />,
                    }}
                  />
                )}
              </p>
              <ChartStatus history={history} status={staticPage ? "unavailable" : status} />
              {staticPage ? <p className="rl-note">{t("snapshot.enableJavaScript")}</p> : null}
            </div>
          </header>

          {staticPage ? (
            <StaticPriceChart />
          ) : (
            <PriceChart candles={history.candles} loading={awaitingLive} />
          )}
          <ChartMethod />
          <Footer />
        </div>
      </main>
      <BackToTop />
      <SpeedInsights />
    </div>
  );
}
