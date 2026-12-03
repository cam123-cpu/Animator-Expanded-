# Getting Path Rider onto Cool Math Games

Cool Math Games accepts HTML5 games from outside developers. **Check their
current developer and submission page before you submit.** Their requirements,
contract terms and contact process change over time, and this file doesn't
replace them.

## What the game already handles

- [x] Pure HTML5/JavaScript with no plugins, no build step and no external
      requests. Every asset is bundled, so it runs offline inside an iframe.
- [x] Fits any window size. The play field is the largest square that fits, so
      it works at common iframe sizes (800×600, 960×640) and on phones.
- [x] Keyboard and touch controls.
- [x] Mute button on the title, pause and in-game screens. The setting is saved.
- [x] Pauses when the tab is hidden. Arrow keys and Space don't scroll the host
      page.
- [x] Works even when localStorage is blocked (some iframes block it). Progress
      just won't save.
- [x] Kid-friendly: abstract shapes, no violence or text chat, no data
      collection, no outbound links.
- [x] A How to Play screen appears on first launch.

## Still to do before submitting

- [ ] Play through the whole campaign yourself on desktop and on a phone, and
      note any level that feels unfair.
- [ ] Make a **thumbnail and promo art**. Check the sizes they currently ask for.
- [ ] Write a short **description and instructions** for the game page. The
      README's "What's in it" and "Controls" sections are a good start.
- [ ] Record a 30–60 second **gameplay clip**. Platforms often ask for one, and
      it helps the pitch either way.
- [ ] Decide on a **license**. The repo has none yet, which means all rights
      reserved by default. Talk to the platform about the rights they need
      before you pick one.
- [ ] If they ask for an ads or analytics SDK (some platforms provide their own
      hooks for ad breaks), add it at a natural break. The results screen is
      the obvious spot: `showResults()` in `src/main.js`.
- [ ] Zip the game files for upload: `index.html`, `style.css`, `icon.svg`,
      `src/` and any other `.css` files. Leave out `test/`, `package.json` and
      `.git`.

## Packaging

```sh
git archive --format=zip -o path-rider.zip HEAD index.html style.css icon.svg src
```

(Add any other top-level `.css` files the page links to.)
