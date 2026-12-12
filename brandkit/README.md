# Point & Eat brand kit

Version 1.0 · December 11, 2026. Start with `brand-guide/brand-guide.pdf`.

| Folder | What's in it |
| --- | --- |
| `logo/` | 16 lockups (mark, horizontal, stacked, wordmark × color, white, navy, black) as SVG, plus PNG @1x/2x/4x in `logo/png/`. Wordmark is outlined. |
| `app-icons/ios/AppIcon.appiconset/` | Drop into Xcode. 1024 light, dark and tinted, plus `Contents.json`. |
| `app-icons/android/` | `res/` drops into `android/app/src/main/res` (adaptive foreground/background/monochrome, legacy and round icons for every density). `play-store-icon-512.png`. |
| `web/` | `favicon.ico`, `favicon.svg`, 16/32 PNGs, `apple-touch-icon.png`, `icon-192/512`, `maskable-192/512`, `safari-pinned-tab.svg`, `manifest-snippet.json`. Replaces `public/icons` and `src/app/icon.png`/`favicon.ico`. |
| `og/` | 1200×630 share cards for 12 pages, plus editable templates for blog posts and restaurant items in `og/templates/`. |
| `store/ios/` | 6 App Store screenshots at 6.9" (1320×2868) and 6.5" (1284×2778). |
| `store/play/` | Feature graphic 1024×500 and 6 phone screenshots 1080×1920. |
| `store/splash/` | Launch screens (light/dark) and 2732 Capacitor splash sources. |
| `social/` | Avatars, X header, LinkedIn, YouTube, Facebook; `instagram/` has 6 posts, 3 stories and 2 blank backgrounds. |
| `email/` | Header, logo strip, hero image, and a Supabase "Confirm signup" HTML template. |
| `photography/` | 44 Higgsfield images at 2K PNG (`01`–`44`), web JPGs at 2400 and 1200 px in `photography/web/`. Job IDs in `_jobs.json`. |
| `video/` | Website hero loop (16:9) and social reel (9:16), 1080p, 5 s. |
| `tokens/` | `tokens.css`, `tokens.json`, and `tailwind-theme.css` for `globals.css`. |
| `brand-guide/` | 12-page guide as HTML and PDF. |
| `src/` | Build scripts, the vector master (`mark.mjs`) and fonts (Rubik, Geist, both SIL OFL). |

## Finishing the store screenshots

The phone screens are placeholders, because Apple requires real app captures. Save six screenshots as `store/app-screens/1.png` … `6.png` (1320×2868 from the 6.9" simulator), then run:

```bash
cd brandkit/src && npm install && node build-templates.mjs store
```

## Rebuilding

Everything except the photos and videos is generated from code and costs nothing to rebuild:

```bash
cd brandkit/src && node build-logos.mjs && node build-icons.mjs && node build-templates.mjs && node build-guide.mjs
```

## Notes

- App Store preview videos must be recorded from the real app; the two clips in `video/` are for the website and social.
- `photography/25`, `26` and `27` have blank (black or green) phone screens for compositing real app screens.
- Instagram post calorie and macro figures are illustrative examples, labeled "Estimate"; check them before posting.
