This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Getting Started

First, run the development server:

```bash
pnpm dev
# or
bun dev
```

Open [http://localhost:3456](http://localhost:3456) with your browser to see the result.

To enable the dashboard database status, add these variables to `.env.local`:

```bash
NEXT_PUBLIC_SUPABASE_URL=your-project-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_SITE_URL=http://localhost:3456
```

Then open `/` to verify the server can reach your configured project, or `/login` to sign in with Supabase Auth.

### Financial planner database

Apply `migration-financial-planner-save.sql` before deploying the updated app. It adds the `save_financial_plan` RPC without rewriting existing data. Older schemas without year-scoped income IDs need `migration-financial-planner-income-year.sql` first.

On a fresh Supabase database, apply `script.sql`, `migration-financial-planner-dashboard.sql`, `migration-financial-planner-card-months.sql`, then `migration-financial-planner-save.sql`.

On a disposable database, run `psql -v ON_ERROR_STOP=1 -f tests/financial-planner-save.sql` to check rollback and data preservation.

You can start editing the page by modifying `app/page.js`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
