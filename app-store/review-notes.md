# App Review information

App Store Connect > your app > version 1.0 > App Review Information.

- **Sign-in required:** on
- **User name:** `appreview@pointandeat.com`
- **Password:** the one you typed when you ran `scripts/create-reviewer.mjs`. It's written down nowhere in this project.
- **Contact information:** your own name, email and phone number. Start the phone number with `+1`.
- **Attachment:** `app-store/review-test-meal.jpg`
- **Notes:** paste this:

```notes
Point & Eat is a food log. You take a photo of a meal, and the app estimates its calories and macros. You can check and change every estimate.

SIGN IN
Use the demo account above with Email and Password, not Sign in with Apple. It has three weeks of sample meals, weigh-ins and workouts, and 50 free scans.

TEST A SCAN
1. Tap the blue + button, then Scan Food.
2. The first time, the app asks "Allow AI features?" and names the companies that process the photo (Anthropic and OpenAI). Tap Allow.
3. Allow the camera, point it at any food and take the photo. No food nearby? Open the attached meal picture on another screen, or save it to Photos and use + > Upload Photo.
4. The meal is added to Home, usually in 5 to 15 seconds. You can leave the camera or the app while it works.
5. Tap the meal to see each ingredient. Tap Fix Results to correct it in your own words.
If you tap Not now in step 2, no photo or text is sent to an AI company, and search, barcode, favorites and manual entry all still work.

SUBSCRIPTIONS
Open Profile > Plan. It shows both plans: com.pointandeat.app.monthly and com.pointandeat.app.annual. Restore Purchases, Terms and Privacy Policy are on the same screen. It also opens by itself when an account has used its 50 free scans.
A plan unlocks AI logging (photo, label, voice and text). Everything else is free and stays usable after closing the plans screen. The 50 free scans are a feature of the app for new accounts. They need no payment details and never turn into a paid plan.

APPLE HEALTH
Optional: Profile > Integrations & activity > Apple Health. With permission, the app reads workouts, active energy, steps and weight to adjust the calorie goal, and writes meals, water and weight that you log. Health data is never used for advertising. The coach and weekly summary use totals from it only if AI was allowed.

HEALTH INFORMATION
The app gives general nutrition estimates, not medical advice. The formulas and sources are at Profile > Help & about > How we calculate.

DELETE AN ACCOUNT
Profile > Account > Delete account. Please do this last, or with a new account, because it removes the demo account.

ALSO INCLUDED
Home Screen and Lock Screen widgets, Siri and Shortcuts actions, and optional reminders. Finished scans are delivered in the background by push notification. The app has no ads and does no tracking.
```

Before you paste, check two things: the demo account signs in on your own iPhone, and one scan works with it. Run the script again before every new submission, so the sample data is recent and all 50 scans are back.
