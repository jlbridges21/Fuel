import "server-only";
import { opsEnv, serverEnv } from "../../env";
import type { RenderableTemplate } from "./render";
import { renderEmail } from "./render";
import { SAMPLE_FACTS, mergeValuesFor } from "./merge";
import { loadFacts } from "./send";

/**
 * Editor/test previews. Uses one user's facts (counts only) or sample values.
 * Links are inert placeholders: no real unsubscribe/survey token is minted.
 */
export async function renderPreview(tpl: RenderableTemplate, userId?: string | null) {
  const facts = userId ? await loadFacts(userId) : SAMPLE_FACTS;
  const appUrl = serverEnv.appUrl.replace(/\/$/, "");
  const values = mergeValuesFor(facts, { appUrl, vars: { cancel_survey_url: `${appUrl}/cancel-survey?t=preview`, unsubscribe_url: `${appUrl}/unsubscribe?t=preview` } });
  const rendered = renderEmail(tpl, values, { appUrl, postalAddress: opsEnv.companyPostalAddress, unsubscribeUrl: `${appUrl}/unsubscribe?t=preview`, preview: true });
  return { ...rendered, values, sample: !userId, userFound: Boolean(facts) };
}
