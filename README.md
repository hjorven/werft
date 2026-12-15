# Keel & Plank

An idle shipyard game in a copper-engraving style. Start on a beach with a dinghy, lay planks by hand,
hire shipwrights, run a timber chain, launch ever larger ships and send them on trade routes.
Plays in the browser on desktop, tablet and phone, in English and German.

Live: https://keelandplank.jorven.de

## Development

```bash
npm ci
npm run dev          # local server
npm test             # unit and balance tests
npm run balance      # test player table (first run, all player types)
npm run build        # production build into dist/
npm run e2e          # Playwright (Chromium and WebKit)
```

Debug presets: `/?debug=1&fresh=1&preset=150&tab=fleet` starts from the state of the test player after 150 minutes.

## Structure

- `src/core` game rules without DOM (fixed 100 ms tick, deterministic, offline simulation)
- `src/render` Three.js scene, engraving shader
- `src/chart` sea chart (2D canvas), `src/audio` synthesized sounds
- `src/ui` interface, `src/i18n` English and German texts
- `tools/player.ts` test player used by the balance tests

## Deploy

Static assets only, served by the Cloudflare Worker `jorven-werft`:

```bash
npm run build && npx wrangler deploy
```

## License

Code under the MIT license. Fonts under the SIL Open Font License (see `public/fonts/OFL.txt`).
