# Studio Misъl — studiomisal.com

The studio's website. Static files, served by GitHub Pages from the root of `main`:
every commit pushed to `main` goes live on https://studiomisal.com within a minute or two.

- `index.html` — the page: markup, styles and the scroll controller
- `js/app.js` — the built WebGL scene (spiral sign, comet, sparks, smoke)
- `source/main-final.js`, `source/spiral.json` — the scene's source. Rebuild with
  `npx esbuild source/main-final.js --bundle --minify --format=iife --loader:.json=json --outfile=js/app.js`
  (needs `npm i three esbuild`)
- `media/`, `fonts/`, `brand/` — films, images, typefaces, logo
- `CNAME` — the custom domain; do not delete
