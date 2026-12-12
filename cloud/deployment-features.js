// The browser receives feature flags and optional public price labels.
export function stripePrices() {
  return {
    creator: process.env.MUTY_STRIPE_CREATOR_PRICE,
    ai: process.env.MUTY_STRIPE_AI_PRICE,
  };
}

export function stripeCheckoutEnabled() {
  const {creator,ai}=stripePrices();
  return Boolean(process.env.MUTY_STRIPE_SECRET_KEY && process.env.MUTY_STRIPE_WEBHOOK_SECRET && creator && ai);
}

export function deploymentFeatures() {
  const analyticsPath = process.env.MUTY_ANALYTICS_BASE_PATH;
  const speedInsightsPath = process.env.MUTY_SPEED_INSIGHTS_BASE_PATH;
  return {
    analytics: (process.env.MUTY_ANALYTICS_PROVIDER || (process.env.MUTY_RUNTIME==='standalone'?'none':'vercel'))==='vercel',
    analyticsPath: /^\/(?:[\w-]+\/)*[\w-]+$/.test(analyticsPath || '') ? analyticsPath : undefined,
    speedInsightsPath: /^\/(?:[\w-]+\/)*[\w-]+$/.test(speedInsightsPath || '') ? speedInsightsPath : undefined,
    stripeBilling: stripeCheckoutEnabled(),
    billingPriceLabels: {
      creator:process.env.MUTY_BILLING_CREATOR_DISPLAY_PRICE,
      ai:process.env.MUTY_BILLING_AI_DISPLAY_PRICE,
    },
    hostedAI: Boolean(process.env.MUTY_OPENROUTER_API_KEY && process.env.MUTY_PLATFORM_TEXT_MODEL && process.env.MUTY_PLATFORM_IMAGE_MODEL),
  };
}
