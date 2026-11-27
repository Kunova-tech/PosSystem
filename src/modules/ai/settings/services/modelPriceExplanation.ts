import type { ModelPricing } from './modelPricesService'

const reasons: Record<string, string> = {
  ADDITIONAL_PRICING:
    'The catalog includes additional charges beyond basic input/output tokens.',
  CONDITIONAL_PRICING:
    'The catalog includes conditional or tiered pricing.',
  UNRECOGNIZED_PRICING_FIELD:
    'The catalog includes pricing fields that are not yet supported.',
  INVALID_PRICING_OBJECT:
    'The catalog pricing structure is not supported.',
  INVALID_OR_UNREPRESENTABLE_BASE_PRICE:
    'The base prices are invalid or exceed supported precision.',
  INVALID_PRICE_OVERRIDES:
    'The conditional pricing structure is not supported.',
  INVALID_ADDITIONAL_PRICE:
    'An additional charge could not be interpreted.',
  MODEL_OR_PRICE_UNAVAILABLE:
    'The model or usable prices were not available in the saved catalog.',
  DETAILS_UNAVAILABLE:
    'A detailed reason is unavailable for this saved pricing snapshot.',
}

export function modelPriceExplanation(pricing: ModelPricing): string {
  if (pricing.catalogStatus === 'NOT_SYNCED') {
    return 'Catalog prices have not been synchronized.'
  }

  if (pricing.catalogStatus === 'BASIC') {
    return 'The saved catalog supports basic input/output token pricing.'
  }

  if (pricing.catalogReason && reasons[pricing.catalogReason]) {
    return reasons[pricing.catalogReason]
  }

  if (pricing.catalogStatus === 'MISSING') {
    return reasons.MODEL_OR_PRICE_UNAVAILABLE
  }

  return reasons.DETAILS_UNAVAILABLE
}