// The browser receives feature flags and optional public price labels.
export function stripePrices() {
  return {
    plus: process.env.MUTY_STRIPE_CREATOR_PRICE,
    pro: process.env.MUTY_STRIPE_AI_PRICE,
  };
}

export function stripeCheckoutEnabled() {
  const {plus,pro}=stripePrices();
  return Boolean(process.env.MUTY_STRIPE_SECRET_KEY && process.env.MUTY_STRIPE_WEBHOOK_SECRET && plus && pro);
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
      plus:process.env.MUTY_BILLING_CREATOR_DISPLAY_PRICE,
      pro:process.env.MUTY_BILLING_AI_DISPLAY_PRICE,
    },
    hostedAI: Boolean(process.env.MUTY_OPENROUTER_API_KEY && process.env.MUTY_PLATFORM_TEXT_MODEL && process.env.MUTY_PLATFORM_IMAGE_MODEL),
  };
}
