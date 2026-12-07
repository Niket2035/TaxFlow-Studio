## TaxFlow Studio

TaxFlow Studio is a local Next.js workspace for income-tax downloads and client
management. The dashboard uses Prisma with SQLite for client records; portal
passwords are encrypted before they are written to the database.

### Setup

From the repository root, initialize the local database and generate Prisma's
client:

```bash
npm run db:push
npm run db:generate
npm run dev --workspace dashboard
```

Open [http://localhost:3000](http://localhost:3000). The main flow is:

- `/` — TaxFlow Studio home
- `/it-suite` — income-tax module selection
- `/tools/26as` — 26AS download workspace
- `/tools/challan` — challan workspace
- `/clients` — client and credential management

The SQLite database is stored at `automation/prisma/taxflow.db` (ignored by
Git). The encryption key and any legacy client-vault data are stored in the
current user's `.automation-suite` directory. Existing encrypted client vault
data is imported into SQLite the first time the dashboard reads the database.

26AS download execution is connected to the existing portal automation.
Challan and AIS/TIS screens are available as workspaces, but their portal
automation is not yet connected.
