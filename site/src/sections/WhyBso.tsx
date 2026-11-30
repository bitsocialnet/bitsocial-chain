import { Building2, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import Section from "./Section";

export default function WhyBso() {
  const { t } = useTranslation();

  // Two lanes with the same three beats, so the only thing that differs at the end is who owns
  // the network. The ETH lane is the counterfactual: rewarding early users in a currency the
  // project would first have had to raise from investors.
  const lanes = [
    {
      id: "eth",
      Icon: Building2,
      heading: t("sections.whyBso.eth.heading"),
      steps: [
        { id: "raise", label: t("sections.whyBso.eth.raise") },
        { id: "sell", label: t("sections.whyBso.eth.sell") },
        { id: "owner", label: t("sections.whyBso.eth.owner") },
      ],
    },
    {
      id: "bso",
      Icon: Users,
      heading: t("sections.whyBso.bso.heading"),
      steps: [
        { id: "giveAway", label: t("sections.whyBso.bso.giveAway") },
        { id: "noSale", label: t("sections.whyBso.bso.noSale") },
        { id: "owner", label: t("sections.whyBso.bso.owner") },
      ],
    },
  ];

  return (
    <Section
      id="why-bso"
      title={t("sections.whyBso.title")}
      supporting={t("sections.whyBso.supporting")}
      quote={t("sections.whyBso.quote")}
    >
      <div className="glass-card paths">
        {lanes.map(({ id, Icon, heading, steps }) => (
          <div key={id} className={`path path-${id}`}>
            <span className="path-head">
              <Icon aria-hidden size={16} strokeWidth={1.8} />
              {heading}
            </span>
            <ol className="path-steps">
              {steps.map((step) => (
                <li key={step.id} className="path-step">
                  {step.label}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </Section>
  );
}
