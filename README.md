# SchoolOS — School ERP

One system for running a school: a **web admin portal**, an **iOS + Android app** for teachers, parents and students, and one **API** behind both. Built from the SchoolOS PRD and the approved wireframes.

| Part | Folder | Stack |
| --- | --- | --- |
| API | `apps/api` | Node 22, Express 5, PostgreSQL 16, Drizzle ORM, Zod, JWT |
| Web admin portal | `apps/web` | Next.js 15, React 19, Tailwind CSS 4, TanStack Query |
| Mobile app (iOS + Android) | `apps/mobile` | Expo SDK 58, React Native 0.88, Expo Router |
| Shared types, permissions, validation | `packages/shared` | TypeScript, Zod |

## What works today

All 12 modules from the PRD are built end to end:

| Module | Web portal | Mobile app |
| --- | --- | --- |
| School setup and users | School profile, academic years, classes, sections, subjects, users and roles, staff logins, year-end promotion, audit log | — |
| Admissions | Enquiry pipeline board, public enquiry form (`/apply/<school code>`), admit → creates student, parent login and fee items | — |
| Students | Search, filters, profile panel, full profile, guardians, Excel/CSV import with dry run, bonafide / character / transfer certificates and ID card (PDF) | — |
| Attendance | Today by class, mark / edit, monthly register, low-attendance list, leave approvals, staff attendance | Teachers mark in under a minute; parents get an alert for absence; calendar for parents |
| Fees | Fee heads and structures, bill a whole class, counter collection with PDF receipts, payment links, defaulters + bulk reminders, concessions with approval, expenses, Tally CSV export | Parents see dues and pay online (UPI / card / net banking), receipts |
| Communication | Notices to everyone / parents / staff / classes / sections with SMS option and read receipts, parent–teacher chat, calendar, notification inbox | Notices, alerts, chat with the class teacher (numbers never shown) |
| Timetable | Grid builder with teacher clash detection, teacher view, substitutions with free-teacher suggestions | Teacher's day; parent's weekly timetable |
| Homework and academics | Homework with submission review, lesson plans, syllabus progress, study material | Teachers post homework; parents submit a photo |
| Exams and report cards | Exam setup, papers, marks entry with deadline and lock, publish, results, ranks, analytics, report card PDF | Teachers enter marks; parents see results and download report cards; online MCQ tests |
| HR and payroll | Staff, leave types, payroll run (EPF, professional tax, loss of pay), approval, payslips (PDF), bank transfer file | Staff check-in, leave requests and balances, payslips |
| Transport | Routes, stops, vehicles, rosters, assign students (+ transport fee), live GPS ping endpoint with "bus is near" alerts | Parents see the stop, the bus's distance and call the driver |
| Library, inventory, hostel | Issue / return with fines added to fees, stock in / out (priced items billed to students), rooms, allotment, in/out register with parent alerts | — |
| Reports | 19 reports with filters and CSV download | — |

Security built in: role-based permissions (11 roles), teachers limited to their own classes, parents limited to their own children, every school's data isolated, an audit trail on every change, OTP sign-in for parents, rotating refresh tokens, rate-limited sign-in, payment signatures verified on the server.

## Run it locally

**You need:** Node 22, pnpm 10 (`corepack enable`), and Docker (or a local PostgreSQL 16).

```bash
pnpm install
docker compose up -d                      # PostgreSQL on localhost:5432
cp apps/api/.env.example apps/api/.env    # then set JWT_SECRET and JWT_REFRESH_SECRET
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate
pnpm db:seed                              # demo school with ~490 students (wipes the database)

pnpm dev:api                              # http://localhost:4000
pnpm dev:web                              # http://localhost:3000
pnpm dev:mobile                           # Expo — scan the QR code with Expo Go
```

### Demo logins

| Who | Sign in with | Password / OTP |
| --- | --- | --- |
| Super Admin | admin@greenfield.school | Password@123 |
| Principal | principal@greenfield.school | Password@123 |
| Office admin | office@greenfield.school | Password@123 |
| Accountant | accounts@greenfield.school | Password@123 |
| Teacher (class teacher of Grade 8 B) | priya.nair@greenfield.school | Password@123 |
| Librarian | library@greenfield.school | Password@123 |
| Parent of Ananya (8 B) and Aarav (4 A) | mobile **98765 43210** in the app | OTP is shown in the app and API log in development |

### Running the app on a phone

1. Install **Expo Go** from the App Store / Play Store.
2. Your phone can't reach `localhost`, so start the app with your computer's LAN address:
   `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000 pnpm dev:mobile`
3. Add `http://192.168.1.20:8081` to `CORS_ORIGINS` in `apps/api/.env` if you also use the web preview (`pnpm --filter @erp/mobile web`).

## Tests

```bash
pnpm test        # 43 API integration tests against a throwaway database (school_erp_test)
pnpm typecheck   # all four packages
```

The tests cover sign-in and OTP, permissions and school isolation, attendance alerts, online and counter payments, concessions, admissions end to end, CSV import, timetable clashes, marks entry and locking, report cards, payroll, bus alerts, library fines, stock limits, hostel capacity and every report.

CI (`.github/workflows/ci.yml`) runs typecheck, API tests, the web build and an Android bundle on every push.

## Going live

| Step | What to do |
| --- | --- |
| Database | Managed PostgreSQL in India (AWS RDS / Azure, Mumbai) for data residency. Daily backups. |
| API | `docker build -f apps/api/Dockerfile -t schoolos-api .` — runs migrations on start. Set every variable in `.env.example`; `NODE_ENV=production` refuses dev secrets. |
| Web | Deploy `apps/web` to Vercel or any Node host with `NEXT_PUBLIC_API_URL` set to the API. |
| Payments | Create a Razorpay account, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and point the webhook at `/api/payments/webhook/razorpay`. Without keys a sandbox gateway is used. |
| SMS | Register your sender ID and templates on DLT (required in India), then set `SMS_PROVIDER=msg91` and the MSG91 keys. |
| Push notifications | `npx eas init` in `apps/mobile`, put the project id in `app.json` → `extra.eas.projectId`, set `EXPO_PUSH_ENABLED=true`. |
| App stores | `npx eas build --platform all` then `npx eas submit`. Needs an Apple Developer account ($99/yr) and a Google Play account ($25 once). |
| File storage | Uploads are saved to local disk (`UPLOAD_DIR`). Move to S3 (Mumbai) before running more than one API server. |

## Not built yet

Be aware of these before a real launch. The PRD lists them, but this codebase doesn't do them yet:

- **Offline attendance** on the app (it needs a connection today).
- **Hindi and regional languages** — the UI is English only.
- **TDS** in payroll (EPF and professional tax are done; professional tax uses a ₹200 flat slab — confirm for your state).
- **Biometric devices** and **GPS hardware** — the API has endpoints to receive check-ins and locations, but no vendor integration.
- **WhatsApp Business** messages (SMS and push are wired).
- **Multi-branch school groups** and **Google / Microsoft sign-in**.
- **Board-specific report card templates** — one clean CBSE-style template is included.
- Parents' sessions use secure storage on phones; the web portal keeps its session in browser storage — move to httpOnly cookies before production.
- Legal: DPDP Act consent flows and a privacy policy need review by a lawyer.

## Project layout

```
apps/api/src
  crud/          generic records for every module (driven by packages/shared/src/resources.ts)
  modules/       workflows: auth, attendance, fees, admissions, exams, hr, transport, …
  lib/           auth, permissions scope, notifications, payments, PDFs, fee maths
  db/            schema, migrations, demo seed
apps/web/app/(app)   one folder per portal screen
apps/mobile/app      family/ (parents, students) and staff/ (teachers, principal)
packages/shared      roles, permissions, field definitions, validation, formatting
```
