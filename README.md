# BookEase: Booking & Appointment System
Project 06, IT-Simplera Solutions Full Stack Internship (Batch 02)

## Tech Stack
React, TypeScript, Vite, Tailwind CSS, Node.js, Express, PostgreSQL, Redis, Docker Compose

## Features
- Customer, Provider and Admin roles
- Provider directory, time slots and temporary holds
- Booking confirmation and cancellation
- .ics download and Google Calendar link
- Provider and Admin dashboards

## Run Locally
```bash
docker compose up -d --build
docker compose cp server/db/init.sql postgres:/tmp/init.sql
docker compose exec postgres psql -U postgres -d booking_db -f /tmp/init.sql
docker compose exec server npm run seed
```
Open http://localhost:3000

## Demo Accounts (local only)
Password: `Password123!`
- admin@demo.com
- ayesha@demo.com
- customer@demo.com

## Pending
- Test report
- API documentation and ER diagram
- Live deployment
- Email reminders not yet verified
