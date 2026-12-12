---

# electron/page-capture.cjs

Source: [`electron/page-capture.cjs`](../../../electron/page-capture.cjs)

---

The screenshot of one element of a page of the built-in browser, whole even where it goes beyond the visible area: with `body` (or `html`) it is the whole page. Used by `images:capture-element` in [main.cjs](main.cjs.md), for the assistant's `screenshot_browser` with a `selector` ([aiTools.js](../src/lib/aiTools.js.md)) and the external agents' `browser_screenshot` ([mcp-server.cjs](mcp-server.cjs.md)).

How it captures: the rectangle of the element is measured in an isolated world (so the page's scripts do not see it); the page is then scrolled one visible area at a time and each piece is captured with `capturePage`; the pieces are stitched into one bitmap and cut into images at most `TILE_HEIGHT` (1400 CSS pixels) high, from top to bottom, so that a long page is not shrunk until it cannot be read. The height is limited to `MAX_HEIGHT` (12,600 CSS pixels, nine images) and the width to what the visible area shows (the page scrolls only vertically): beyond that the result says `truncated`. At the end the page goes back where it was.

- **Fixed and sticky elements** (headers, bars, buttons) are hidden and shown again at the end; the ones that appear only while scrolling are caught at each piece. For the whole page they are hidden from the second piece on (at the top the header is in its place) so they do not repeat; for an element they are hidden from the start, except the ones inside the element or containing it, so a fixed bar does not cover it.
- **Images loading late.** After each scroll the capture waits for the images that are now in view and have not arrived yet — lazy loading (`loading="lazy"`, or a script that sets `src` when the image comes into view) starts them only then — up to 2.5 s per piece (`IMAGE_WAIT_MS`), then two more frames; an image still showing a `data:` placeholder with the real address in `data-src`, `data-lazy-src`, `data-srcset`, `data-lazy-srcset` or `data-original` (WP Rocket, lazysizes and the like) counts as not arrived, until the load that follows the swap; images that fail are not waited for, and the scroll that puts the page back at the end does not wait.
- **Stale frames.** A tab that is not on screen (the hidden working tab of the agents) can return the previous frame after a scroll. So each piece puts a 2-pixel mark of its own colour in the top-left corner and the capture is repeated until the image shows that colour; the mark is then covered with the pixels next to it and removed at the end. Scrolling is `instant`, so a page with `scroll-behavior: smooth` does not give a frame half way.
- Each capture has a timeout (10 s) and runs after `invalidate()`, which asks the page to draw again.
- Allowing DevTools to enlarge the visible area, or `captureBeyondViewport`, is not used: in a `<webview>` it repeats the first screen, because the drawn surface stays as high as the tab.

Errors (in English, shown to the agent): `Missing CSS selector`, `Invalid CSS selector: …`, `No element of the page matches the selector …`, `The element … has no visible size`, `The page did not produce an image in time`.

Exports: `captureElement(contents, selector, { prepare, createFromBitmap })` → `{ images, tag, width, height, truncated }` (each image prepared by `images.prepareImage`, [images.cjs](images.cjs.md)); `planTiles(rect)` and `planSegments(top, bottom, viewport)`, pure (tested in `tests/mcp-web-tools.test.cjs`); `withTimeout`, `TILE_HEIGHT`, `MAX_HEIGHT`.
