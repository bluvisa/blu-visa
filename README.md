# Blu Visa

Blu Visa is an online visa application platform. It will let people apply for visas to travel to other countries, with eligibility based on the applicant's **passport nationality** (not the country they currently live in).

> **Status:** In development. Database migrations 001–005 and 011–013 are applied to the Supabase project, and the admin frontend (Phases 1–5) is implemented. See `database/recovery/RECOVERY_NOTES.md` and `docs/database/service-management.md` for current status and pending verification.

## Who it is for

At launch, Blu Visa will support passport holders from six nationalities:

- Saudi Arabian
- Egyptian
- Kuwaiti
- Emirati
- Omani
- Iraqi

Applicants can live anywhere in the world. The system is designed so that more nationalities and more destination countries can be added later without rebuilding everything.

## Planned technology

| Part | Technology |
| --- | --- |
| Frontend and admin dashboard | Next.js, TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Supabase (PostgreSQL, Authentication, Storage, Row Level Security, Edge Functions where appropriate) |
| Version control | Git |

## Project structure

```
blu-visa/
├── README.md        This file
├── .gitignore       Files Git should not track
├── docs/            Project documentation
├── database/        Database migrations, seed data, and reference data
├── frontend/        The website and admin dashboard (Next.js)
├── backend/         Supabase backend files (e.g. Edge Functions)
├── assets/          Shared flags, icons, and images
└── scripts/         Helper scripts for the whole project
```

### What each folder is for

- **`docs/`** – Written documentation.
  - `product/` – What we are building and why (requirements, user flows).
  - `architecture/` – How the system fits together.
  - `database/` – Notes about the database design.
  - `api/` – Notes about how the parts talk to each other.
  - `decisions/` – A short record of important decisions and the reasons for them.
- **`database/`** – Everything related to data.
  - `migrations/` – Step-by-step changes to the database structure, kept in order.
  - `seeds/` – Starting data to load into the database (countries, currencies, nationalities).
  - `reference-data/` – Source lists of countries, currencies, and destinations that seeds can be built from.
  - `scripts/` – Helper scripts for database tasks.
- **`frontend/`** – The Next.js application (admin dashboard; public website not yet built).
- **`backend/`** – Supabase backend code such as Edge Functions. Empty for now.
- **`assets/`** – Shared files: `flags/`, `icons/`, and `images/`.
- **`scripts/`** – General helper scripts (for example, setup or maintenance tasks).

## A note about `.gitkeep` files

Git does not track empty folders. Each empty folder contains a small hidden file called `.gitkeep` so the folder is kept in version control. You can delete a `.gitkeep` file once its folder has real files in it.

## Security reminders

- Never commit passwords, API keys, or secrets to Git.
- Keep secrets in `.env` files (these are ignored by `.gitignore`).
- Use `.env.example` files (without real values) to show which settings are needed.

## Next steps

Development will happen step by step, starting with planning in `docs/`, then the database, then the frontend and backend.
