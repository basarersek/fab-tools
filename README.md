<h1 align="center">Fab Tools</h1>

<p align="center">
  <b>Fab Free Claimer</b> is an unofficial browser extension for <a href="https://www.fab.com">Fab</a>, for Chrome, Edge, Brave and other Chromium browsers.<br>
  It adds free listings to your library, because Fab makes that slow by hand.
</p>

## Install

You need Chrome, Edge or another Chromium browser of version 123 or newer.

1. Download `fab-free-claimer` as a zip from the [latest release](https://github.com/basarersek/fab-tools/releases/latest).
2. Unzip it into a folder you keep, for example `Documents\Fab Free Claimer`. The browser reads the extension from there, so do not move or delete it later.
3. Open the extensions page of your browser: `chrome://extensions`, `edge://extensions` or `brave://extensions`.
4. Turn on **Developer mode**.
5. Click **Load unpacked** and pick the folder that has `manifest.json` in it.
6. Sign in to [fab.com](https://www.fab.com) in the same browser.

### Update

1. Stop a running claim.
2. Unzip the new release into the same folder and replace the files.
3. Open the extensions page. Check that **Developer mode** is on, because Chrome turns the extension off if you reload it without that. Then press the reload icon on the Fab Free Claimer card. If you forget this step, the popup reminds you.

Your filters, the list of handled items and the countdown stay. They belong to that folder, so a copy loaded from another folder starts empty. If you do load another folder, remove the old copy on the extensions page. Your Fab library is never affected.

The extension uses your Fab login session. Normal free claims use Fab requests. Limited free claims open Epic's official checkout. It does not save login credentials or purchase tokens.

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
3. Press **Start**. A fab.com tab opens in the background and does the work. Keep it open. It closes by itself after a successful run.
4. Watch the counts. The log under **Activity** shows every added listing.

Tip: with **Quixel Megascans only** on, leave **Engines** empty. Most Quixel items are FBX and glTF, and only a few carry the Unreal Engine tag.

### Limited time free

1. Press **Claim** on the ticket at the top. Search filters do not apply. The extension chooses free Professional, otherwise free Personal.
2. Keep the Fab tab open. Each unowned asset opens its own checkout tab. No unrelated cart items are included.
3. Complete CAPTCHA or review any agreement if Fab asks. The checkout tab comes to the front once and the popup shows that you are needed. The extension records success only after Fab confirms ownership.
4. The button shows **Claimed** and stays disabled when all current assets are owned. Reset clears saved progress but does not remove ownership. A new promotion unlocks the button.
5. **In background** is on by default. Turn it off if you want to see each checkout open in front. A change applies from the next checkout.
6. Turn on **Notify me**, the bell on the ticket, for notices about new assets. The popup and toolbar keep their countdowns.

### When Fab needs you

The extension does the claiming, but some steps are always yours: a CAPTCHA, a license or refund agreement, an age check or a parental PIN. The checkout tab then comes to the front once and the popup says why. Finish the step and the claim goes on by itself. Close the tab to skip that item. The extension never solves a CAPTCHA and never accepts an agreement for you.

### Version 1.7.3

Limited claims now run in the background, and the new **In background** switch turns that off. With it on, the checkout tab opens behind your current tab and closes after Fab confirms ownership. It comes to the front once if Fab needs you, such as for a CAPTCHA or an agreement, or if the checkout stops moving. One failed item no longer ends the run. The Fab tab that the popup opened closes after a successful run, unless you opened it in the meantime.

The claimer works with the current Epic checkout again, which changed how it sends the price. The checks for a zero total are as strict as before. If you are not signed in, the popup says so within seconds. An old Fab tab no longer needs a reload. The popup says so when new files in the folder still have to be loaded.

### Version 1.7.1

A claim or a normal search now starts even when Fab opens slowly or the popup is closed right after the click. The popup shows **Opening Fab** while it waits up to one minute, and **Stop** cancels it. If Fab does not open, the reason stays visible when you open the popup again.

### Version 1.7.0

Fab Owned Library is no longer part of this project. Fab now shows owned assets properly itself, so the separate library is no longer needed. The last version stays available in [release v1.6.0](https://github.com/basarersek/fab-tools/releases/tag/v1.6.0).

An installed copy keeps working but gets no more updates. You can remove it on the extensions page. Removing it deletes its local catalog, so export first if you want to keep it. Your Fab library is not touched.

Fab Free Claimer works the same as in 1.6.0.

Run `bun test tests/limited.test.js` from the repository folder for local checks. Run `node tools/preview/shoot.mjs` to check the popup in light and dark with sample data and save pictures of them. See [checkout verification](claimer/TESTING.md) for the observed flow and live test result. No build is required.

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

## Limits and safety

- Fab's terms forbid automated access. Using this extension may put your account at risk. Use it at your own risk.
- The default waits keep requests slow. Do not lower them far.
- This project is not affiliated with Epic Games or Fab.

## Support

<p align="center">
  <a href="https://buymeacoffee.com/basarersek"><picture><source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/basarersek/basarersek/main/assets/coffee_still.webp"><source type="image/avif" srcset="https://raw.githubusercontent.com/basarersek/basarersek/main/assets/coffee.avif"><img src="https://raw.githubusercontent.com/basarersek/basarersek/main/assets/coffee_still.webp" width="640" alt="Buy me a coffee. If my work helps you, you can support it at buymeacoffee.com/basarersek."></picture></a>
</p>

## License

MIT. See [LICENSE](LICENSE).
