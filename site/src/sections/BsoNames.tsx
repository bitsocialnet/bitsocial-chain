import { ArrowRight, UserRound, UsersRound } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { NAMES_PATH } from "@/lib/site";
import Section from "./Section";

export default function BsoNames() {
  const { t } = useTranslation();
  const choices = [
    {
      href: NAMES_PATH,
      icon: UsersRound,
      example: "gardening.bso",
      label: t("names.hero.titleCommunity"),
    },
    {
      href: `${NAMES_PATH}?for=profile`,
      icon: UserRound,
      example: "alice.bso",
      label: t("names.hero.titleProfile"),
    },
  ];

  return (
    <Section
      id="bso-names"
      title={t("sections.bsoNames.title")}
      supporting={t("sections.bsoNames.supporting")}
    >
      <div className="bso-choices">
        {choices.map(({ href, icon: Icon, example, label }) => (
          <a key={href} className="glass-card bso-choice" href={href}>
            <span className="bso-example" aria-hidden="true">
              <span className="flow-icon">
                <Icon size={20} strokeWidth={1.75} />
              </span>
              <bdi dir="ltr">{example}</bdi>
            </span>
            <span className="bso-action">
              {label}
              <ArrowRight aria-hidden size={17} strokeWidth={1.8} className="rtl:-scale-x-100" />
            </span>
          </a>
        ))}
      </div>

      <p className="tree-caption">
        <Trans
          i18nKey="sections.bsoNames.manage"
          components={{ manageLink: <a className="section-link" href={NAMES_PATH} /> }}
        />
      </p>
    </Section>
  );
}
