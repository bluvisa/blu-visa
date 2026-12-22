// Pure pricing display rules for the Services list, route service cards, and
// service details. Client-safe: no I/O and no server imports.
//
// Migration 013 prices Visa services per processing/entry combination, so Visa
// rows must never fall back to the legacy flat service fee columns. Digital
// Arrival Card services keep their existing single-price/age-band pricing.

import { validateAgePriceRules } from "./pricing-rules";
import {
  priceRulesFor,
  type VisaConfiguration,
} from "./visa-config-rules";

export const VISA_PRICING_LABEL = "Configured per combination";

export type VisaPricingDisplay = {
  kind: "visa_per_combination";
  /** Enabled processing/entry combinations that need age pricing. */
  enabledCombinationCount: number;
  /** Enabled combinations whose age bands form a complete valid price set. */
  pricedCombinationCount: number;
  /** True only when at least one combination is enabled and all are priced. */
  pricingComplete: boolean;
};

export type FlatFeePricingDisplay = {
  kind: "flat_fee";
  governmentFeeUsdCents: number;
  serviceFeeUsdCents: number;
  totalUsdCents: number;
};

export type ServicePricingDisplay =
  | VisaPricingDisplay
  | FlatFeePricingDisplay;

export function buildVisaPricingDisplay(
  config: VisaConfiguration,
): VisaPricingDisplay {
  const enabledCombinations = config.combinations.filter(
    (combination) => combination.isEnabled,
  );
  let priced = 0;
  for (const combination of enabledCombinations) {
    const rules = priceRulesFor(
      config,
      combination.processingLevel,
      combination.entryType,
    );
    if (rules && rules.length > 0 && validateAgePriceRules(rules).ok) {
      priced += 1;
    }
  }
  return {
    kind: "visa_per_combination",
    enabledCombinationCount: enabledCombinations.length,
    pricedCombinationCount: priced,
    pricingComplete: enabledCombinations.length > 0 && priced === enabledCombinations.length,
  };
}

export function visaPricingSummaryText(
  display: VisaPricingDisplay,
): string {
  if (display.enabledCombinationCount === 0) {
    return "No enabled combinations";
  }
  const combinations = `${display.enabledCombinationCount} enabled combination${
    display.enabledCombinationCount === 1 ? "" : "s"
  }`;
  const summary = `${display.pricedCombinationCount} of ${combinations} priced`;
  return display.pricingComplete ? summary : `${summary} · Pricing incomplete`;
}
