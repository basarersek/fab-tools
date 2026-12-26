# Limited claims

## Verified checkout

Observed in Chrome on September 9, 2026.

The promotion page contains `js-json-data-prefetched-data`. Its `/i/blades/free_content_blade` entry lists the current assets in `tiles[].listing`. Links in descriptions are not promotion members.

Fab supplies license offer IDs in `/i/listings/{uid}`. The product page refreshes prices through `/i/listings/{uid}/prices-infos`. Select free Professional first, then free Personal. A discount percentage alone is not enough.

The page configuration supplies `epicFabLiveNamespace` and `epicFabMerchantGroup`. Fab opens `/payment/web/purchase` with `offers=1-{namespace}-{offerId}--`, `merchantGroup=UE_MKT`, and `salesChannel=Windows-Store-FabWeb`.

The checkout document supplies a fresh `purchaseToken` input. Fab handles this token and CAPTCHA. The extension does not save or reuse either value.

The checkout requests `/v2/purchase/initialize`, then `/v2/purchase/order-preview` from `payment-website-pci.ol.epicgames.com`. The observed preview has one Professional offer, zero total, zero payment, and no payment items.

Measured again in December 2026: with a zero total the page asks only for `GET /v2/purchase/initialize` and no preview. The price is in `purchasePricing` and `lineOffers` of that answer. The live run of 1.7.2 confirmed the order body rules for this path: no unknown field was reported.

The extension presses the official free button only after a verified price. Without a preview it needs `isTotalPriceZero: true`, `discountTotalPrice: 0`, one line with the expected offer and namespace, quantity 1 and `discountedPrice: 0`, and no subscription. If the page asks for any preview, that order must pass its own checks too. The submission guard checks `/v2/purchase/confirm-order` again. It rejects nonzero amounts, reward spending, saved payment methods, missing CAPTCHA results, unknown fields, quick purchase and duplicate submissions. Any agreement controls and any visible CAPTCHA require user action.

With **In background** on, the checkout tab stays in the background. With it off, each checkout opens in front and the earlier tab returns when it closes. The choice is read when each checkout opens. A background tab comes to the front once per checkout, when a CAPTCHA, an agreement or a required form is visible, when the button cannot be found, when another page such as a sign in opens, or when the checkout does not change for 45 seconds. That time is `CHECKOUT_PATIENCE_MS` in `content.js`. A checkout that times out, is closed or has no free license counts as one failed item. A changed promotion, a missing sign in or an unsafe order stops the run.

Success requires a fresh `/i/users/me/listings-states?listing_ids={uid}` response with `acquired: true`. A completed checkout response or an old saved success is not enough.

## Local checks

From the repository folder, run `bun test tests/limited.test.js`.

The checks cover promotion membership, new promotions, current free prices, license choice, unsafe orders, submission guards, button races, and ownership verification. No build is required.

## Live result

On December 26, 2026, in Helium on Windows, one limited run of 1.7.2 claimed all 3 current assets with the Professional license. It ran in background tabs and took about 25 seconds. No CAPTCHA or agreement appeared. A separate request to Fab afterwards showed `acquired: true` for all three.

Helium is the only browser used live with the current checkout. Edge and Chrome were used only with local stand ins. Real CAPTCHA, EU waiver, age gate and PIN pages are not tested live. The **In background** switch came after that run, in 1.7.3, and is tested only with local stand ins.

### Earlier versions

An earlier limited claim run changed RPG Crafting and Environment VFX from `acquired: false` to `acquired: true`. The other two current assets were already owned. Fab reported all three as owned after the run. The user confirmed that the popup showed “Limited free claimed” with its button disabled.

The button also stays disabled during startup and after completion.

The current version is Fab Free Claimer 1.7.3. The release archive contains the extension files without a build step.

Normal claims added 15 assets in Chrome. Atmospheric Skybox returned HTTP 500; its server error remains unresolved. Start checks cover an unavailable background and stale tabs without duplicate injection. Rating checks cover five stars with at least five ratings using the current Fab response shape.
