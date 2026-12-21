# Gas Price Pro

Tomorrow's Toronto & GTA regular gas price, flagged when it moves more than 3¢, with a history chart and a fill-up calculator.

- **Live page:** served by GitHub Pages from this repo.
- **Data:** `scripts/update.mjs` reads the [CityNews Toronto gas prices page](https://toronto.citynews.ca/toronto-gta-gas-prices/) (forecasts by En-Pro) and writes `data/prices.json`. `data/history.json` keeps every daily price ever seen, so the history grows over time.
- **Schedule:** `.github/workflows/update-prices.yml` runs every 2 hours, commits new data and republishes the page. Run it by hand from the Actions tab ("Run workflow").

On iPhone: open the page in Safari, tap Share, then **Add to Home Screen**.

Local test: `node scripts/update.mjs` (or `node scripts/update.mjs saved-page.html`), then serve the folder with any static server.
