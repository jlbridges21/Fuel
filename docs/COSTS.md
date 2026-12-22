# Point & Eat — Operating cost estimate

Target: **≤ $2/month for two regular users.** Estimate: **about $0.25–$0.50/month in AI usage**, $0 infrastructure on free tiers.

## Prices used (verified November 2026)

| Model | Use in Point & Eat | Input / 1M tokens | Output / 1M tokens |
|---|---|---|---|
| Claude Haiku 5.5 (`claude-haiku-5-5`) | Default for photos, labels, text, corrections, coach, summaries | $0.10 | $0.50 |
| Claude Sonnet 5.5 (`claude-sonnet-5-5`) | Optional (Admin) — higher accuracy | $2.00 | $10.00 |
| GPT-4o mini Transcribe | Voice fallback only (when the browser can't transcribe) | ≈ $0.003 / minute of audio | |
| GPT-5 nano / mini | Optional alternatives | $0.05 / $0.25 | $0.40 / $2.00 |

Anthropic prices are from Anthropic's model table (Nov 2026; Haiku price applies to prompts ≤100K tokens, which all Point & Eat requests are). OpenAI prices came from third-party trackers in Nov 2026 and are marked "verify" in the database. Check both against the providers' pricing pages and update them in **Admin → AI settings → Price table** if needed. Past requests keep the price recorded when they ran.

## Per-request assumptions (Haiku 5.5, extended thinking disabled, low effort)

| Request | Input tokens | Output tokens | ≈ Cost |
|---|---|---|---|
| Food photo (1 photo, resized to 1280 px ≈ 1,600 image tokens + prompt/schema) | ~3,300 | ~900 | **$0.0008** |
| Extra photo angle | +1,600 | — | +$0.00016 |
| Text / voice description | ~1,700 | ~700 | $0.0005 |
| Fix Results (sends the meal as JSON, not the photo) | ~2,200 | ~900 | $0.0007 |
| Portion changes like "I only ate half" | handled in code | | **$0** |
| Nutrition label (1,800 px, high detail) | ~3,300 | ~400 | $0.0005 |
| Coach message (compact data summary + last 8 messages) | ~3,800 | ~350 | $0.0006 |
| Weekly summary (statistics only) | ~800 | ~250 | $0.0002 |
| Voice transcription (~20 s, only when needed) | | | $0.001 |
| Favorites, repeat meals, search, manual entry, barcode, statistics | no AI | | **$0** |

Newer Claude tokenizers count about 30% more tokens than older ones; these numbers already lean high.

## Monthly scenarios (2 users, 30 days)

| Usage | 3 scans/user/day | 5 scans/user/day |
|---|---|---|
| Photo scans | 180 × $0.0008 = $0.14 | 300 × $0.0008 = $0.24 |
| Text logs (2/user/day) | $0.06 | $0.06 |
| Voice (10/user/month, server fallback) | $0.03 | $0.03 |
| AI corrections (1/user/day) | $0.04 | $0.04 |
| Coach (~20 messages/user/week) | $0.10 | $0.10 |
| Labels (2/user/week) | $0.01 | $0.01 |
| Weekly summaries (≤ 1/user/week) | <$0.01 | <$0.01 |
| **Total** | **≈ $0.38** | **≈ $0.48** |

### What would push past $2
- Switching **photo analysis to Sonnet 5.5** (~20× Haiku): ~$0.016/scan → 300 scans ≈ $4.70/month. Do this only if Haiku's accuracy disappoints, and consider raising the budget.
- Very long coach conversations (history is capped at 8 messages).
- Many multi-photo scans (each extra angle ≈ +20%).

## Safeguards in place
- **$2 per person per calendar month (UTC)**, covering every AI feature. It is a hard limit for that person only; everyone else is unaffected, and manual logging, favorites, search and barcode keep working.
- There is **no app-wide cutoff**. Admins are warned when total spend passes the alert level (default $25). With many active users the total can reach (users × $2), so keep a provider spend limit too.
- Every request reserves its highest likely cost before calling the provider, one request at a time per person, so simultaneous requests can't overshoot.
- Per-user throttle (default 8/minute, 60/hour) stops runaway loops.
- **Also set a spending limit in the provider console** (Anthropic Console → Billing → Spend limits; OpenAI → Settings → Limits). Provider budgets may be alerts rather than hard caps depending on the provider — check the wording in your console.

## Infrastructure
| Service | Plan | Cost |
|---|---|---|
| Supabase (database, auth, private photo storage, pg_cron) | Free | $0 — free projects can pause after a period of inactivity; regular daily use keeps it awake. |
| Vercel (hosting) | Hobby | $0 for personal, non-commercial use. |
| USDA FoodData Central | Free API key | $0 (1,000 requests/hour). |
| Open Food Facts | Free | $0 |

Meal photos are ~150–300 KB each after compression and are deleted after 90 days, so two people stay well within free storage.
