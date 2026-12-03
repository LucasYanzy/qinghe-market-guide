# Qinghe Market Operations

Qinghe is an internal dashboard for the Rutgers community market project. It records market-day sales, payments, inventory and supplier quotes. Operators can import existing spreadsheets, export records, compare market stops and test procurement or cross-subsidy scenarios. The interface defaults to English and also supports Simplified Chinese.

[Open the dashboard](https://lucasyanzy.github.io/qinghe-market-guide/) · [Operations and developer guide](operations/README.md) · [Source repository](https://github.com/LucasYanzy/qinghe-market-guide)

## Use the hosted dashboard

Choose **Example** to explore synthetic records or **My records** to enter actual records. Actual records stay in the same browser profile and website origin. The hosted app has no shared server database. Use **Import & export** to save an Excel workbook or JSON backup before changing browsers, moving to another device or clearing website data.

## Develop locally

Use Node.js 24 or later and npm. Run these commands from the repository root.

```sh
cd operations
npm ci
npm run dev
```

Open [localhost:5186](http://127.0.0.1:5186). This mode saves **My records** in a local SQLite database. To test the static build and its browser storage, run the public preview commands in the developer guide. [Run modes and configuration](operations/README.md#run-locally)

```sh
npm run check
npx playwright install chromium
npm run test:ui
npm run test:public
```

## Source and deployment

| Location | Purpose |
| --- | --- |
| [operations/src](operations/src) | React interface, chart navigation, record filters, and spreadsheet I/O |
| [operations/shared](operations/shared) | Validation, record identity, metrics, and procurement calculations |
| [operations/server](operations/server) | Loopback Express API and SQLite persistence |
| [operations/tests](operations/tests) | Unit, integration, and browser regressions |
| [Pages workflow](.github/workflows/pages.yml) | Builds and publishes `operations/dist-public` after checks on `main` |

The developer guide explains where to make each type of change, which checks exercise it, how to reproduce bugs with example data, and how to recover from storage or spreadsheet errors. [Source map](operations/README.md#source-map) · [Tests and release](operations/README.md#tests-and-release) · [Troubleshooting](operations/README.md#troubleshooting)

## Legacy customer platform

The repository root also holds the historical customer, vendor and school application. GitHub Pages currently serves the dashboard from `operations/`. The private historical repository stores the former deployed source and working copy under the tags `archive/pre-internal-2026-11-16/production` and `archive/pre-internal-2026-11-16/working-copy`. [Historical repository](https://github.com/LucasYanzy/Rutgers-Community-Farmers-Market)
