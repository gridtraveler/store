# Wanderframe Studio: store website

A static website hosted free on GitHub Pages at https://store.gridtravelerlabs.com.
It has no server. Every page reads the files in `data/`, and buyers pay on the shop service each item links to.

## Add a checkout link or game link
1. Open `data/items.json` on GitHub and click the pencil (Edit).
2. Find the item by its `"title"`. Fill in the links:
   ```json
   "buy": {
     "personal": "https://payhip.com/b/AbCd",
     "commercial": "https://payhip.com/b/EfGh",
     "extended": ""
   },
   "play": "https://gridtraveler.itch.io/drone-flight"
   ```
   - Only licenses that have a link are offered. An item with no links shows "Coming soon".
   - `play` adds a "Try it live" button that opens the game.
3. Click **Commit changes**. The site updates within a minute or two.

## Add a new item
1. Upload a watermarked preview image (JPG, about 1600 px wide) to `media/`, plus a smaller copy named `..._t.jpg` (about 600 px).
2. In `data/items.json`, copy an existing item block, give it a new `"id"`, and change the title, description, category, prices (in cents) and image paths.
   - Categories: `photo`, `video`, `art`, `projection`, `game`, `unreal`
   - Prices use cents, so `2499` means $24.99.
3. Upload the full-resolution original to the shop service (Payhip, Gumroad…), never to this repository. Then paste its link into `"buy"`.

Other files:
- `data/projects.json`: portfolio case studies
- `data/capabilities.json`: the Capabilities page
- `data/config.json`: site name, tagline, `checkoutName` (shown as "Secure checkout by …") and an optional `contactUrl`
