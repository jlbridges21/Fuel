# App Privacy answers

App Store Connect > App Privacy > Get Started. These match the code, `ios/App/App/PrivacyInfo.xcprivacy` and the published Privacy Policy. If one changes, change all three.

- **Do you or your third-party partners collect data from this app?** Yes.
- **Is any of it used for tracking?** No, for every type. There are no ads and no ad networks, and the app doesn't ask to track.

| Data type | Tick these uses | Linked to the person | What it is |
| --- | --- | --- | --- |
| Name | App Functionality | Yes | First name |
| Email Address | App Functionality | Yes | Sign-in. Hide My Email works |
| Health | App Functionality | Yes | Weight, measurements, nutrition, targets, and the Apple Health types the person turns on |
| Fitness | App Functionality | Yes | Workouts, steps and active energy |
| Photos or Videos | App Functionality | Yes | Meal, label and progress photos the person takes or picks |
| Audio Data | App Functionality | Yes | A voice note about food, turned into text and not kept |
| Customer Support | App Functionality | Yes | Messages sent from Send feedback |
| Other User Content | App Functionality | Yes | Meals, notes, recipes and coach questions |
| User ID | App Functionality | Yes | Account number, also given to RevenueCat |
| Device ID | App Functionality | Yes | The iPhone's notification address, only if reminders are on |
| Purchase History | App Functionality | Yes | Which plan, and when it renews or ends |
| Product Interaction | Analytics, App Functionality | Yes | Simple events such as "finished setup" |
| Crash Data | App Functionality | No | Sentry. Meals, health data, addresses and sign-in details are removed first |

**Leave everything else off**, including: Physical Address, Phone Number, Payment Info (Apple handles it), Location, Sensitive Info, Contacts, Browsing History, Search History (searches are answered and not kept), Advertising Data, Performance Data and Other Diagnostic Data.

Companies that receive data, all named in the Privacy Policy: Supabase, Vercel, Resend, Sentry, RevenueCat and Apple. Anthropic and OpenAI receive some only after the person allows AI features.
