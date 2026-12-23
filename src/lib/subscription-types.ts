/** What a person sees about their own subscription. Shared by the server and the app. */
export interface SubscriptionView {
  product_id: string;
  status: "trialing" | "active" | "in_grace" | "billing_issue" | "cancelled_pending" | "expired" | "refunded" | "paused";
  billing_period: "monthly" | "annual" | "weekly" | "lifetime" | "other" | null;
  current_period_end: string | null;
  will_renew: boolean;
  store: string;
}
