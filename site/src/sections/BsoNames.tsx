import { ArrowRight, UserRound, UsersRound } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { NAMES_PATH } from "@/lib/site";
import NameComparison, { SAMPLE_KEY } from "@/names/NameComparison";
import Section from "./Section";

export default function BsoNames() {
  const { t } = useTranslation();
  const choices = [
    {
      href: NAMES_PATH,
      icon: UsersRound,
      example: t("names.plate.placeholderCommunity"),
      label: t("names.hero.titleCommunity"),
    },
    {
      href: `${NAMES_PATH}?for=profile`,
      icon: UserRound,
      example: t("names.plate.placeholderProfile"),
      label: t("names.hero.titleProfile"),
    },
  ];

  return (
    <Section
      id="bso-names"
      title={t("sections.bsoNames.title")}
      supporting={t("sections.bsoNames.supporting")}
    >
      <NameComparison publicKey={SAMPLE_KEY}>
        <span className="bso-examples">
          {choices.map(({ href, icon: Icon, example }) => (
            <span key={href} className="bso-example">
              <Icon size={19} aria-hidden="true" />
              <bdi dir="ltr">{example}.bso</bdi>
            </span>
          ))}
        </span>
      </NameComparison>
      <div className="bso-choices">
        {choices.map(({ href, label }) => (
          <a key={href} className="glass-card bso-choice" href={href}>
            {label}
            <ArrowRight aria-hidden size={17} strokeWidth={1.8} className="rtl:-scale-x-100" />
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
