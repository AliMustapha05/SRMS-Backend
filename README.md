# SRMS Backend (FixTech)

Express + MySQL API for the SRMS frontend.

## Setup

1. Create the `srms` database: run the CREATE TABLE script, the insert data script, then `Landing Page Tables.sql`.
2. Copy `.env.example` to `.env` and put your MySQL settings in it (host, user, password, database, port). The `.env` file is not pushed to GitHub.
3. Install the packages and start the server:

```
npm install
npm start
```

The server runs on http://localhost:5000. Start it before the frontend (`npm start` in `srms-frontend`).

## APIs

| Method | URL | Used by |
|---|---|---|
| GET | `/landing` | Landing page: all content (texts, services, devices, benefits, contact, hours) |
| GET | `/landing/track/:id` | Landing page: Track Your Repair |
| POST | `/auth/login` | Login page: email + password (bcrypt) |
| GET | `/dashboard/admin` | Admin dashboard |
| GET | `/dashboard/cashier` | Cashier dashboard |
| GET | `/dashboard/technician/:id` | Technician dashboard |

The other pages (customers, devices, repairs, inventory, billing, ...) still use the frontend mock data.
