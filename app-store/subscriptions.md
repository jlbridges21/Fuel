# Subscriptions

App Store Connect > your app > Monetization > Subscriptions. Product IDs can never be changed or reused, so copy them exactly.

- **Subscription group reference name:** `Point & Eat Plans`
- **Group display name (English, U.S.):** `Point & Eat Plans`

| | Monthly | Annual |
| --- | --- | --- |
| Reference name | `Monthly` | `Annual` |
| Product ID | `com.pointandeat.app.monthly` | `com.pointandeat.app.annual` |
| Duration | 1 month | 1 year |
| Price (United States) | $6.99 | $39.99 |
| Availability | United States | United States |
| Display name (30 characters) | `Point & Eat Monthly` | `Point & Eat Annual` |
| Description (45 characters) | `Photo, label, voice and text logging` | `A year of photo, label and voice logging` |
| Introductory offer | none | none |
| Family Sharing | off | off |
| Level in the group | 1 | 1 |

Put both plans at the **same level**, because they give the same things.

**Review screenshot (both):** `app-store/screenshots/review-plans.png`

**Review notes (both):**

```subnotes
Open Profile, then Plan. The screen shows both plans with the price, period, what is included, the renewal terms, Restore Purchases, Terms and Privacy Policy. It also appears by itself when someone has used their 50 free scans. The plan unlocks AI logging: photo, label, voice and text. Everything else in the app is free.
```

**Billing grace period:** Subscriptions > Billing Grace Period > Set Up: 16 days, all renewals, Production and Sandbox. The app keeps access on during it.

The first time, both subscriptions must be sent **together with the app version**: on the version page, under In-App Purchases and Subscriptions, select both before you press Add for Review.
