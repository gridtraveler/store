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

## Add a video (YouTube or Vimeo)
Videos live on YouTube (free, unlimited, and fast everywhere). Never upload video files to this repository.
1. Upload the video to YouTube. Set it to **Unlisted** if you don't want it to appear in YouTube search.
2. Copy its link (Share → Copy). Any form works: `youtube.com/watch?v=…`, `youtu.be/…`, `/shorts/…` or a Vimeo link.
3. Open `data/items.json` (or `data/projects.json` for a portfolio case study), find the item, and set `"video"`:
   ```json
   "video": "https://youtu.be/dQw4w9WgXcQ"
   ```
   For several videos, use a list: `"video": ["https://youtu.be/AAA", "https://youtu.be/BBB"]`
4. Commit. The item page shows the player under the image, the tile gets a "▶ Video" badge, and a case study shows the video in place of its cover image.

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
