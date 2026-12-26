<h1 align="center">Fab Tools</h1>

<p align="center">
  Two unofficial browser extensions for <a href="https://www.fab.com">Fab</a>, for Chrome and Edge.<br>
  <b>Fab Free Claimer</b> adds free listings to your library.
  <b>Fab Owned Library</b> keeps a local catalog of what you own.<br>
  Both exist because Fab makes these two jobs slow by hand.
</p>

## Install

1. Get the extensions from the [latest release](https://github.com/basarersek/fab-tools/releases/latest): one zip per extension. Unzip each into a folder you keep. Or clone this repo and use the `claimer` and `library` folders.
2. Open `chrome://extensions` or `edge://extensions`.
3. Turn on **Developer mode** at the top right.
4. Click **Load unpacked** and pick the unzipped folder. Repeat for the second extension.
5. Log in to [fab.com](https://www.fab.com) in the same browser.

Chrome only installs packed extensions from its Web Store, so these come as zip files. To update, unzip the new release over the old folder and press the reload icon on the extensions page.

Both extensions use your Fab login session. Normal free claims and library sync use Fab requests. Limited free claims open Epic's official checkout. The extensions do not save login credentials or purchase tokens.

## Fab Free Claimer

<p align="center">
  <img src="docs/claimer-logo.png" width="64" alt="Fab Free Claimer logo">
</p>

<p align="center">
  <img src="docs/claimer-idle.png" width="360" alt="Filters">
  &nbsp;&nbsp;
  <img src="docs/claimer-claiming.png" width="360" alt="Claiming">
</p>

### Why

Fab has thousands of free listings, and each one takes a click, a license choice, and a page load to claim. Nobody does that two thousand times. This extension does the clicking for you, with filters so you only take what you want, at a pace that does not hammer Fab.

### What it does

- Finds free listings on Fab and adds them to your library, one by one.
- Filters: search text, Quixel Megascans only, listing types, engines, min stars, min rating count, mature content.
- Skips listings you already own. Nothing is added twice.
- Picks the free Professional license when a listing has one, else the free Personal one.
- Works in batches, so adding starts a few seconds after Start.
- Pause normal free search, change settings, then Resume. Stop a limited claim from the popup.
- Remembers what it did, so the next run only handles new listings.
- Claims only assets in Fab's current promotion list. Links inside descriptions are ignored.
- Uses the official checkout for promotional discounts. Checks the selected license, zero total, and zero payment before submission.
- Verifies ownership after checkout before recording success.
- Disables the limited button immediately during a run. Shows Claimed when all current assets are owned. A new promotion unlocks it.
- Optional watch: reads the Until date on the page, sets a timer for just after the drop, and shows a Chrome notice with new items. The popup counts down live, the toolbar icon shows time left.

### Use

1. Click the extension icon.
2. Set the filters. The defaults get all free Quixel Megascans 3D models.
3. Press **Start**. A fab.com tab opens in the background and does the work. Keep it open.
4. Watch the counts. The log under **Activity** shows every added listing.

Tip: with **Quixel Megascans only** on, leave **Engines** empty. Most Quixel items are FBX and glTF, and only a few carry the Unreal Engine tag.

### Limited time free

1. Press **Claim** on the ticket at the top. Search filters do not apply. The extension chooses free Professional, otherwise free Personal.
2. Keep the Fab tab open. Each unowned asset opens its own checkout. No unrelated cart items are included.
3. Complete CAPTCHA or review any agreement if Fab asks. The popup shows when action is needed. The extension records success only after Fab confirms ownership.
4. The button shows **Claimed** and stays disabled when all current assets are owned. Reset clears saved progress but does not remove ownership. A new promotion unlocks the button.
5. Turn on **Notify me**, the bell on the ticket, for notices about new assets. The popup and toolbar keep their countdowns.

### Version 1.6.0

New design for both extensions, in light and dark. Better keyboard use. The popup works at browser zoom. The library page stays fast with thousands of items. Rechecking an unlisted item keeps its title, picture and tags. This release has Fab Free Claimer 1.6.0 and Fab Owned Library 1.5.0.

Run `bun test tests/limited.test.js` from the repository folder for local checks. Run `node tools/preview/shoot.mjs` to check both pages in light and dark with sample data and save pictures of them. See [checkout verification](claimer/TESTING.md) for the observed flow and live test result. No build is required.

### Filters

| Filter | Meaning |
| --- | --- |
| Search | Text search on Fab. Optional. |
| Quixel Megascans only | Exact seller match, not a text search. |
| Types | Listing types to include. None checked means all. |
| Engines | Engine tags to include. None checked means all. |
| Min stars | Skip listings with an average rating below this. |
| Min ratings | Skip listings with fewer ratings than this. |
| Hide mature | Skip listings Fab marks as mature. On by default. |

### Advanced

| Setting | Default | Meaning |
| --- | --- | --- |
| Seconds between adds | 2 to 4 | Random wait between two adds. Slower is safer for your account. |
| Pages per batch | 20 | Search pages of 24 listings collected before adding them. |
| Pages fetched at once | 4 | Parallel search page requests. |
| Ownership checks at once | 8 | Parallel checks for listings you already own. |

A changed field shows a small arrow that restores its default.

## Fab Owned Library

<p align="center">
  <img src="docs/library-logo.png" width="64" alt="Fab Owned Library logo">
</p>

<p align="center">
  <img src="docs/library.png" width="800" alt="Library page">
</p>

### Why

Two reasons. The first is finding things again. Once you own a few hundred assets, finding one again on Fab is hard. The library page has no tag filter, no seller filter, and no way to see everything at once. A friend asked for exactly this after giving up on the Fab library. This extension keeps your own catalog in the browser and gives the owned side the kind of filtering Fab only offers on the store side. Narrow by format, license, type, seller, tag, and date added, all at once, and read the result as a grid of images. Picking the right asset out of a thousand stops being a scrolling exercise and becomes a couple of clicks.

The second reason is the JSON itself. A coding agent cannot log in to Fab and browse your library, but it can read a file. Export once and an agent can answer questions across everything you own, pick assets for a scene from your own collection instead of inventing names, or write a script that acts on the list.

### What it does

- Opens a full tab with everything you own on Fab: image, title, seller, type, category, tags, formats, rating, license, acquired date.
- Search and filter by type, format, license, seller, tag, date added, unlisted status, and mature content. Sort by newest, A to Z, or by type.
- Click an item for its gallery, facts, and description. Open it on Fab, recheck it, or copy its JSON.
- Export the filtered list as one JSON file.
- The catalog lives in your browser. Sync adds only what is new.

### Use

1. Click the extension icon. The library tab opens.
2. Press **Sync**. The first run reads your whole library and fetches details for every item. Later runs fetch only new items.
3. Pick types on the picture shelf at the top and use the sidebar for the other filters. Press **Export** at the top right to save the current list as JSON.

### Filters

| Filter | Meaning |
| --- | --- |
| Search | Matches title, seller, category, tags, and description. |
| Types | The picture shelf at the top. Listing type: 3D model, material, and so on. |
| Status | In library, unlisted, or all. Plus a mature content switch. |
| Formats | The file formats a product ships, grouped the way Fab groups them. Picking two shows products with either one. |
| Licenses | The license your copy carries, usually Personal or Professional. |
| Added since | How recently the product landed in your Fab library. |
| Sellers | Who published it. |
| Tags | Fab's own tags. Picking two shows only products carrying both. |

### Sync

| Action | Meaning |
| --- | --- |
| Sync | Walks your library list, fetches details only for items not yet in the catalog. Safe to stop and run again. |
| Full resync | A switch in the settings. Turn it on, then press Sync. Fetches details again for every item. Refreshes tags, images, ratings, and unlisted status. |
| Recheck | In the detail panel of an item. Asks Fab about that one item now. |
| Unlisted | The seller unlisted the product. You still own it and can download it on Fab. Pick Unlisted at the top of the sidebar to see these products. |

### Settings

Open them with the settings button at the top right.

| Setting | Default | Meaning |
| --- | --- | --- |
| Details at once | 4 | Listing details fetched at the same time. |
| Wait in ms | 300 | Pause after each group of details. |
| Cards per page | 300 | Cards drawn before the Show more button. Zero shows all. |
| Raw data in export | off | Adds the untouched Fab library record to each exported item. |
| Copy diagnostics | | Copies counts, settings, the log, and one raw library record. Paste it when reporting a problem. |
| Reset catalog | | Deletes the local catalog. Your Fab library is not touched. Sync again to rebuild. |

### Export format

Every field is plain JSON, so an agent or a script can read it without touching Fab. Point one at the file with a question like "list every rock asset I own with a rating above four" or "group my library by seller and write a summary".

```json
{
  "exportedAt": "2026-09-07T10:00:00.000Z",
  "count": 1,
  "items": [
    {
      "uid": "578d0ceb-5ccb-425f-abd5-e791a21551b6",
      "title": "African Slate Quarry",
      "url": "https://www.fab.com/listings/578d0ceb-5ccb-425f-abd5-e791a21551b6",
      "listingType": "3d-model",
      "category": { "name": "Mountain", "path": "environments/mountain" },
      "tags": ["Quarry", "Rock", "Stone"],
      "seller": "Quixel Megascans",
      "sellerUrl": "https://www.fab.com/sellers/Quixel%20Megascans",
      "thumbnail": "https://media.fab.com/image_previews/...jpg",
      "images": ["https://media.fab.com/image_previews/...jpg"],
      "formats": ["unreal-engine", "fbx"],
      "rating": { "average": 4.2, "count": 44 },
      "isFree": true,
      "isMature": false,
      "publishedAt": "2026-08-18T13:03:51.624864Z",
      "description": "Explore the African wilderness.",
      "library": { "assetUid": "...", "acquiredAt": "2026-09-06T20:11:02Z", "license": "Professional" },
      "status": "ok",
      "syncedAt": "2026-09-07T09:58:41.000Z"
    }
  ]
}
```

## Limits and safety

- Fab's terms forbid automated access. Using these tools may put your account at risk. Use them at your own risk.
- The default waits keep requests slow. Do not lower them far.
- This project is not affiliated with Epic Games or Fab.

## License

MIT. See [LICENSE](LICENSE). Icons have their own licenses, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
