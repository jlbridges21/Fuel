# Point & Eat Health Sync — one-time Shortcut setup (developer)

Point & Eat is a web app, so it can't read Apple Health directly. The **Point & Eat Health Sync** shortcut acts as the bridge. You build it **once** on your iPhone and share its iCloud link. Everyone else then installs it with one tap from Point & Eat's setup wizard and never edits it.

> **Why not generate the file automatically?** Since iOS 15, shared shortcuts have to be signed by Apple through iCloud. A shortcut file built by a script can't be installed reliably, so it isn't provided here. Building it once by hand takes about 10–15 minutes.

## How it works

1. In Point & Eat, the user taps **Get my code**. This creates an 8-character pairing code that works once and expires after 15 minutes.
2. The user taps **Open shortcut & pair**. Point & Eat opens `shortcuts://run-shortcut?name=Point%20%26%20Eat%20Health%20Sync&input=text&text=CODE`, which hands the code to the shortcut.
3. On its first run, the shortcut exchanges the code at `POST /api/health/pair` for a **restricted sync key** (`fhs_…`):
   - The key can only **write** activity data. It can't read anything.
   - The server stores only a hash of the key.
   - The user can revoke it in Point & Eat.
4. The shortcut saves the key to `iCloud Drive/Shortcuts/Point & Eat/sync-key.txt`. This is the only way Shortcuts can remember a value between runs.
   - The file is private to the user's iCloud.
   - It contains no password and nothing else.
5. Every run after that reads the day's totals from Health and calls `POST /api/health/sync` with `Authorization: Bearer <key>`. Point & Eat works out who the user is from the key alone.

## Build it (on your iPhone, Shortcuts app → +)

Name the shortcut exactly **`Point & Eat Health Sync`**. The name matters, because Point & Eat opens it by name.

Replace `https://fuel-omega-ashy.vercel.app` with your app URL if it ever changes.

### Part 1: Receive the pairing code (optional input)

1. Tap the **ⓘ / settings** button and turn on **Show in Share Sheet** so the shortcut can receive input. Set accepted input types to **Text** only.
   - On newer iOS versions, the first action shows "Receive **Text** input from **Share Sheet**". Set **"If there's no input"** to **Continue**.
   - Point & Eat's link passes the code as text input.

### Part 2: Load or create the sync key

2. **Text** → `https://fuel-omega-ashy.vercel.app` → **Set Variable** `FuelURL`.
3. **Get File** from *Shortcuts* folder, path `Point & Eat/sync-key.txt`. Turn **Error If Not Found** OFF. → **Set Variable** `Key`.
4. **If** `Key` **does not have any value**:
   1. **If** `Shortcut Input` **has any value**:
      - **Set Variable** `Code` = Shortcut Input.
   2. **Otherwise**:
      - **Ask for Input**, Text, prompt *"Paste your Point & Eat code"*, **Default Answer = Clipboard**.
      - **Set Variable** `Code` = Provided Input.
   3. **End If**.
   4. **Get Device Details** → Device Name.
   5. **Get Contents of URL** `FuelURL` + `/api/health/pair`:
      - Method **POST**.
      - Request Body **JSON** with two fields: `code` (Text) = `Code`, and `device` (Text) = `Device Name`.
   6. **Get Dictionary Value** `token` from *Contents of URL*.
   7. **If** *Dictionary Value* **does not have any value**:
      - **Get Dictionary Value** `error` from *Contents of URL* → **Show Alert** (title "Point & Eat", message = that value) → **Stop This Shortcut**.
   8. **End If**.
   9. **Save File**: the token *Dictionary Value*, to `Shortcuts`, subpath `Point & Eat/sync-key.txt`. Turn **Ask Where to Save** OFF and **Overwrite If File Exists** ON.
   10. **Set Variable** `Key` = Dictionary Value.
5. **End If**.

### Part 3: Read today's totals from Health

Repeat this pattern for each metric below. Grouping by **Day** returns Apple Health's daily total instead of every individual sample, which is also much faster.

- **Find Health Samples**:
  - *Type is* (metric)
  - *Start Date is today*
  - **Group By: Day**
  - Sort none, no limit
- **Calculate Statistics** → **Sum** of Health Samples.
- **Set Variable** (variable name below).

| Health type | Variable |
|---|---|
| **Active Energy** (required) | `Active` |
| Resting Energy | `Resting` |
| Steps | `Steps` |
| Exercise Minutes (Apple Exercise Time) | `ExerciseMin` |
| Walking + Running Distance | `Distance` |

**Weight (optional):**
- **Find Health Samples**: *Type is* Weight, Sort by **Start Date**, **Latest First**, **Limit 1**.
- **Get Details of Health Samples** → **Value**.
- **Set Variable** `Weight`.

**Date:**
- **Current Date** → **Format Date**, Custom, `yyyy-MM-dd` → **Set Variable** `Today`.
- **Current Date** → **Format Date**, ISO 8601 → **Set Variable** `SentAt`.

### Part 4: Send to Point & Eat

1. **Get Contents of URL** `FuelURL` + `/api/health/sync`:
   - Method **POST**.
   - Headers:
     - `Authorization` = `Bearer ` + `Key` (there is a space after "Bearer").
     - `Content-Type` = `application/json`.
   - Request Body **JSON**:

     | Key | Type | Value |
     |---|---|---|
     | `version` | Number | 1 |
     | `date` | Text | `Today` |
     | `sent_at` | Text | `SentAt` |
     | `active_kcal` | Number | `Active` |
     | `resting_kcal` | Number | `Resting` |
     | `steps` | Number | `Steps` |
     | `exercise_min` | Number | `ExerciseMin` |
     | `distance` | Number | `Distance` |
     | `weight` | Number | `Weight` |

   - Units default to the user's Point & Eat setting:
     - Imperial means mi and lb; metric means km and kg.
     - Energy is assumed to be kcal ("Cal"). If someone's Health app is set to kJ, add `energy_unit` (Text) = `kJ`.
2. **Get Dictionary Value** `message` from *Contents of URL*.
3. **If** *Dictionary Value* **has any value**:
   - **Show Notification** with *Dictionary Value*.
4. **Otherwise**:
   1. **Get Dictionary Value** `error` → **Show Alert** with that error.
   2. **If** *Contents of URL* **contains** `revoked` → **Delete Files** `Point & Eat/sync-key.txt` (turn Confirm off).
      - This lets the next run pair again cleanly.
   3. **End If**.
5. **End If**.

**Optional: catch late Apple Watch updates for yesterday.**
- Duplicate the Active Energy block with *Start Date is yesterday*.
- Add it as `yesterday_active_kcal` (Number) in the same request body. You can do the same for `yesterday_resting_kcal` and `yesterday_steps`.

## Test, then publish

1. In Point & Eat: **Profile → Integrations & activity → Apple Health → Set up**. Go through **Pair** and tap **Open shortcut & pair**.
2. Allow Health access when iOS asks: tap **Turn On All** for the types above, then **Allow**. If Shortcuts asks to connect to your Point & Eat domain, tap **Always Allow**.
3. You should see the notification "Point & Eat synced ✓ N active calories today", and the wizard advances on its own.
4. **Check accuracy:**
   - Compare *N* with **Health app → Browse → Activity → Active Energy → today**.
   - Do the same for Steps.
   - If the numbers differ by a lot (for example roughly double), the grouping didn't de-duplicate across your iPhone and Apple Watch on your iOS version. Fix it by adding the filter **Source is** *(your Apple Watch name, or "Connect" for Garmin)* to each Find Health Samples action. Users can't change filters in a shared shortcut, so in that case keep the source filter generic or tell users which source to pick.
5. **Before sharing**, delete `Point & Eat/sync-key.txt` from Files → iCloud Drive → Shortcuts so you start clean. Shared shortcuts never include files, so your key isn't shared either way.
6. **Share:**
   - Long-press the shortcut → **Share** → **Copy iCloud Link**.
   - The link looks like `https://www.icloud.com/shortcuts/abcdef…`.
7. Add it to Vercel as **`FUEL_APPLE_HEALTH_SHORTCUT_URL`** and redeploy. The wizard's **Install shortcut** button appears only once this is set.

## Garmin users

Point & Eat's preferred Garmin option is the **direct connection** using Garmin's official Personal API, which doesn't need this shortcut at all. The "Garmin Connect via Apple Health" option uses this same shortcut.

If you use that option, have the user put **Connect** at the top of Health → Active Energy (and Steps) → **Data Sources & Access**. That way Apple Health prefers the Garmin numbers.

## Limitations (Apple platform)

- A web app can't run a shortcut silently in the background.
  - **Sync** in Point & Eat opens the Shortcuts app; the user then switches back to Point & Eat, which refreshes automatically.
  - Personal Automations (Time of Day, **Run Immediately**) run without anyone tapping, but iOS may skip reading Health data while the phone is locked.
- Personal Automations can't be shared in a link. Each user adds a Time-of-Day automation once, and the setup wizard walks them through it.

## Optional: send individual workouts

Point & Eat also accepts individual workouts in the same sync request. Each one is matched against workouts you logged by hand, so the same session is only counted once. Add a `workouts` list to the JSON the Shortcut sends:

```json
"workouts": [
  { "id": "<workout UUID>", "type": "Running", "start": "2026-11-28T10:04:55-06:00", "duration_min": 92, "distance": 7.0, "active_kcal": 830 }
]
```

- `type` can be any Apple workout name. Point & Eat maps "Running", "Outdoor Walk", "HKWorkoutActivityTypeCycling" and similar to its own types.
- `distance` uses the same unit as the rest of the sync (your Point & Eat units unless `distance_unit` is set).
- `id` is optional but recommended. With it, re-syncing the same workout updates it instead of adding another copy. Without one, Point & Eat uses the start time and type.
- Workouts you remove in Point & Eat stay removed on later syncs.
