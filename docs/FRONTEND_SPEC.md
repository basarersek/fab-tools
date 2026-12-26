# Front end spec

Two extensions, one look: the claimer popup and the library page. The brief is creative, clean, professional and practical.

## Idea

Assets are samples on a shelf, and the tools are the labels on them. Each extension gets one signature piece. Everything around it stays quiet.

* Claimer: the **ticket**, a coupon for limited time free with a live countdown and a tear off side that holds the claim button.
* Library: the **type shelf**, a row of tiles across the top where each listing type shows a picture from your own library, its name and its count. It is also the type filter.

## Rules

* Pictures and numbers lead. Lines are thin, spacing is even, surfaces are flat.
* Ink and paper. There is no accent colour, green, amber and red mean status and are the only colours.
* One solid button per view. While an offer can be claimed, Claim is solid and Start is an outline, otherwise Start is solid. During a run nothing is solid in the popup, when paused Resume is. On the library page Sync is solid only while the catalog is empty, otherwise Resume while paused or Open on Fab.
* One plain title per panel or empty state. Never a second line that repeats or explains it.
* Buttons use plain usual words. A reset or clear button is visible only when there is something to clear.
* Controls that cannot be used right now are hidden, not greyed out, when another control takes their place.
* No box inside a box. Anything with a frame or its own background may not sit inside, or contain, another one. Groups are made with space, alignment and at most one thin line between them. Header, footer, sidebar and panels share the page background.
* Choices such as types, engines, tabs, sort, status and tags are plain text in even columns, without cells, frames or filled chips. The chosen one is marked by darker text and a line under the whole word or a tick.
* Fields have a single edge at the bottom, not a full frame. The shapes that remain are few and on purpose: the ticket, the buttons, the pictures and one floating layer (popover or tooltip) at a time.
* Not allowed: gradients as decoration, glow, neon, glass, pill clouds, icons in front of every label, uppercase spaced labels, emojis, staggered entrance animation.
* No dashes in any text the user reads.
* No comments in code. No magic numbers in component rules, use the tokens.

## Tokens

Light and dark follow the system through `color-scheme: light dark` and `light-dark()`.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#ffffff` | `#151413` | Main surface |
| `--bg-side` | `#f3f2f0` | `#1e1d1b` | Picture backing |
| `--bg-raised` | `#ffffff` | `#2a2826` | Popover, tooltip |
| `--ticket-paper` | `#edebe7` | `#292724` | Ticket, only in `popup.css` |
| `--fill` | black 5% | white 7% | Button under the pointer |
| `--fill-strong` | black 13% | white 17% | Pressed or open button, scrollbar |
| `--line` | black 11% | white 10% | Every divider |
| `--edge` | `#85827d` | `#7e7b75` | Edge of buttons, fields, boxes, line under links |
| `--text` | `#191816` | `#f3f1ec` | Text, chosen marks, focus ring |
| `--word` | `#45423d` | `#d0ccc4` | Choice that is not chosen |
| `--text-soft` | `#625f5a` | `#a6a29b` | Secondary text, counts |
| `--solid` | same as text | same as text | Solid button, box and switch that are on |
| `--solid-hover` | `#3a3835` | `#ffffff` | Solid under the pointer |
| `--solid-press` | `#000000` | `#d2cec6` | Solid pressed |
| `--on-solid` | `#ffffff` | `#191816` | Text on solid |
| `--good` | `#187336` | `#4cc772` | Added, finished |
| `--warn` | `#955700` | `#f0a53a` | Paused, action needed, unlisted |
| `--bad` | `#c5221f` | `#ff6b62` | Failed, delete |

Text keeps a contrast of 4.5, also on the ticket, and control edges keep 3. Radius: 2, 3, 4. Spacing: 4, 8, 12, 16, 24. Control height: 30, small 24.

Fonts come from the system, nothing is loaded.

* Label font for headings, counts, countdown and tile names: `Bahnschrift, "DIN Alternate", "Segoe UI Variable Display", system-ui, sans-serif`
* Text font: `"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`
* Log font: `"Cascadia Mono", Consolas, ui-monospace, monospace`
* Numbers that change use tabular figures. Text size is 13, small text 12, nothing below 11.

Motion is 120 to 200 ms, opacity and transform only, and off with reduced motion.

## Shared files

`base.css` holds tokens and base controls and is the same file in both extensions.

* **Button**: the shape of a label, cut corners at the left and square at the right. The shape is a mask on `::before` for the fill (`--body`) and on `::after` for the edge (`--rim`), so text and focus ring are never cut. Pressed or open cuts the corners deeper. Kinds: primary (solid), quiet (outline), plain (no edge), danger (red edge), small.
* **Icon button**: no edge, filled only while pressed or open.
* **Choice words** (`.seg`, `.tile`): a thin line under the word on hover, a 2 pixel line and strong text when chosen.
* **Links** (`a`, `.link`): always underlined, the line gets darker on hover.
* **Fields**: bottom edge only, 2 pixels on focus. Number fields can carry a reset arrow.
* **Checkbox and switch**: solid when on.
* **Focus**: a 2 pixel ring in the text colour. The edge of the button hides while the ring shows.
* Tooltip and scrollbar. Scrollbars stay 12 wide so they are easy to grab.

Icons live in `icons/ui.svg` as symbols and are used with `<use href="icons/ui.svg#name">`. Only symbols that are used stay in the file. Brand marks appear only where the row is a real brand (engines and 3D programs).

## Logos

Claimer is one label, library is a label in front of two more on edge. `icons/logo.svg` is the mark in the page header and follows the theme. The PNG icons are ink with a paper rim, so they stay visible on a dark toolbar. The 16 pixel icon has its own drawing on whole pixels.

## Claimer popup

Size is 380 by 600, and the default state needs no scrolling. The footer never scrolls away.

1. **Header**: logo, name, switch between Filters and Activity. Activity carries a small status dot during a run.
2. **Ticket**: title, countdown in the label font, `Notify me` toggle, and the claim side with `Claim` or `Claimed`. Round notches and a dotted tear line separate the two sides. Without a known end date the countdown is left out and the ticket still looks complete.
3. **Filters**: search, Quixel Megascans only, types as plain text choices in three even columns, engines as one row of three on the same columns, min stars, min ratings, hide mature content, Advanced as a disclosure. All and None stay for types and engines.
4. **Activity**: four counts with their colour, then the log, which fills the rest and stays at the newest line. An empty log shows one plain title.
5. **Footer**: a result bar made of four parts (added, owned, skipped, failed) over what is left, the status text, and the buttons. Idle shows Start and Reset. A run shows Pause or Resume, and Stop. A limited run has no Pause. Status text is visible in both views and may wrap.

Starting a run, or opening the popup during one, shows Activity. Paused runs keep Filters usable, because Resume sends the changed values.

## Library page

1. **Toolbar**: logo and name, search, Sync, Export with its count, settings button. During a sync, Pause or Resume and Stop take the place of Sync.
2. **Type shelf**: All first, then one tile per type with a recent picture, name and count. Several types can be picked. It scrolls sideways when it runs out of room.
3. **Sidebar**: status as a segmented control, hide mature content, then formats, licenses, added since, sellers and tags as compact rows with counts. Tags stay small toggles with a search field. Sections fold and remember it. Clear shows only on a section with a selection. The sidebar stays resizable.
4. **Grid head**: count, removable marks for active filters with one `Clear all`, sort, card size.
5. **Grid**: picture first, then title, seller, and one line with type and rating. No box around the card. Unlisted items carry a small mark on the picture.
6. **Detail panel**: docked beside the grid and resizable. Picture, gallery, title, seller, Open on Fab, Recheck, Copy JSON, facts, tags, description. Copy gives visible feedback.
7. **Settings popover**: full resync, details at once, wait, cards per page, raw data in export, copy diagnostics, reset catalog.
8. **Status bar**: progress or last sync at the left, log toggle at the right. The log opens above it.

Empty catalog: `Log in to fab.com, then sync your library` with a Sync button. No match: `No assets match these filters` with a Clear button.

Keyboard: `/` goes to search, arrows move through cards, Enter opens, Escape closes the top layer only. Every control shows focus.

Small screens: below 1100 the detail panel lies over the grid. Below 820 the sidebar opens from a Filters button. Below 600 the toolbar takes two rows and nothing scrolls sideways except the shelf and the gallery.

## What must not change

* `background.js`, `content.js`, `limited.js`, `checkout.js`, `checkout-guard.js` and both manifests.
* Message types, storage keys, IndexedDB name and store, `localStorage` keys, export format and file name.
* Every existing feature, default value and limit. No new permission, request or dependency.
* `tests/limited.test.js` passes without edits. It runs `popup.js` against plain fake elements, so top level code there may only use what those fakes offer.

## Preview and checks

`tools/preview` runs both pages outside the browser store with sample data.

* `node tools/preview/serve.mjs` opens every state on a local address.
* `node tools/preview/shoot.mjs` saves pictures of every state to `dist/preview` and fails on console errors, sideways overflow, a popup taller than 600, missing icons, low text contrast, or different `base.css` files.
* `node tools/preview/smoke.mjs` loads both real extensions in a throwaway browser profile without network and fails on errors.
* `node tools/preview/sheet.mjs` puts the pictures and the icons together into sheets in `dist/preview/sheets`, as listed in `sheets.json`.
