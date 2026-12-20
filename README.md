# Glorivé website

The public storefront for [glorive2him.com](https://glorive2him.com).

This repository holds only the website's design and code. It contains no passwords, keys or customer information:
products, photos and orders live in Glorivé's private Google Sheet, and payments are handled by Stripe Checkout.

- `build.mjs` builds every page from `data/catalog.json` (fetched from the store automatically).
- `assets/` holds the logo, fonts, styles and the shopping-bag script.
- `.github/workflows/deploy.yml` rebuilds and publishes the site on GitHub Pages when the owner presses
  **Publish website changes** in the admin dashboard, and every 3 hours.

Set the repository variable `STORE_API_URL` to the Apps Script "Store API" link. Full setup: `store/README.md` in the private glorive-bms repository.

© Glorivé. All rights reserved. The Glorivé name and logo may not be reused.
