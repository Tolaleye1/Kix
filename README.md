# Kix

A sneaker storefront built with Astro, React, TypeScript, and Wix-managed headless. The vision: spin shoes in 3D, customize individual parts, and order your design.

## Current features

- Responsive homepage with live products and categories from Wix.
- Member sign-in, registration, password recovery, and account pages.
- Reusable UI components and a design system at `/design-system`.
- PostHog analytics with deliberate events and privacy controls.

Product browsing pages, cart, checkout, and 3D customization are still planned. Homepage shopping actions currently show coming-soon messages.

## Local development

Use a Node.js version supported by the installed Wix CLI. The project includes Node 24.22.1 as a local development dependency.

```sh
npm ci
npm run wix env pull
npm run dev
```

Access to the linked Wix project is required to pull its environment configuration. Keep credentials in `.env.local`; `.env.example` lists optional analytics settings. Products, prices, and inventory are managed in Wix.

Open `http://localhost:4321`. Use port **4321** for local authentication. On Windows, use `npm.cmd` if PowerShell blocks `npm`.

## Commands

```sh
npm run check     # Type checking
npm run build     # Production build
npm run preview   # Wix-hosted preview
```

## Project structure

- `src/pages/` — storefront and account routes.
- `src/components/` — page components and reusable UI.
- `src/wix/` — Wix catalog, cart, and member integrations.
- `src/styles/` — design tokens and page layouts.
- `src/scripts/` — browser interactions and analytics.
- `public/` — static assets and local fonts.
- `tests/` — analytics and proxy checks.

Kix uses its own branding. Credited stock photos on account pages are placeholders and do not represent Kix products.
