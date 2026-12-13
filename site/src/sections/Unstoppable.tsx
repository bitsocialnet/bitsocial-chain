import { FlaskConical } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import {
  NATIVE_ROLLUPS_URL,
  OWN_L2_RATIONALE_URL,
  POST_QUANTUM_URL,
  PRINCIPLES_URL,
  PROOF_OF_CONCEPT_URL,
} from "@/lib/site";
import Locks from "./Locks";
import Section from "./Section";

function researchLink(href: string) {
  return <a className="section-link" href={href} target="_blank" rel="noopener noreferrer" />;
}

export default function Unstoppable() {
  const { t } = useTranslation();

  const locks = [
    {
      label: t("sections.unstoppable.locks.noAdminKeys.label"),
      note: t("sections.unstoppable.locks.noAdminKeys.note"),
    },
    {
      label: t("sections.unstoppable.locks.noPrivilegedNode.label"),
      note: t("sections.unstoppable.locks.noPrivilegedNode.note"),
    },
    {
      label: t("sections.unstoppable.locks.noGatekeeper.label"),
      note: t("sections.unstoppable.locks.noGatekeeper.note"),
    },
    {
      label: t("sections.unstoppable.locks.noSponsor.label"),
      note: t("sections.unstoppable.locks.noSponsor.note"),
    },
  ];

  return (
    <Section
      id="unstoppable"
      title={t("sections.unstoppable.title")}
      supporting={
        <Trans
          i18nKey="sections.unstoppable.supporting"
          components={{
            designLink: researchLink(OWN_L2_RATIONALE_URL),
            quantumLink: researchLink(POST_QUANTUM_URL),
          }}
        />
      }
    >
      <div className="glass-card spec">
        <Locks locks={locks} />

        <p className="spec-foot">
          <FlaskConical aria-hidden size={15} strokeWidth={1.8} />
          <span>
            <Trans
              i18nKey="sections.unstoppable.proofOfConcept"
              components={{
                proofLink: researchLink(PROOF_OF_CONCEPT_URL),
                nativeLink: researchLink(NATIVE_ROLLUPS_URL),
                principlesLink: researchLink(PRINCIPLES_URL),
              }}
            />
          </span>
        </p>
      </div>
    </Section>
  );
}
