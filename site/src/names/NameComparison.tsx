import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export const SAMPLE_KEY = "12D3KooWNsF2eMrdw3YFPycAaFEvZ9Eq3ekhNL3vrAAfN6dAwXLp";

export default function NameComparison({
  isProfile = false,
  publicKey,
  children,
}: {
  isProfile?: boolean;
  publicKey: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <div className="nm-compare">
      <div className="nm-compare-card">
        <p className="nm-compare-label">
          {t(isProfile ? "names.plate.withoutProfile" : "names.plate.withoutCommunity")}
        </p>
        <p className="nm-compare-key" dir="ltr">
          {publicKey}
        </p>
      </div>
      <div className="nm-compare-card" data-highlight="true">
        <p className="nm-compare-label">
          {t(isProfile ? "names.plate.withProfile" : "names.plate.withCommunity")}
        </p>
        <p className="nm-compare-name">{children}</p>
      </div>
    </div>
  );
}
