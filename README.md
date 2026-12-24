# Leadflow Bot

Telegram CRM for inbound leads, assignment, status tracking and team notifications.

## Stack
- Node.js 20+
- TypeScript
- grammY (Telegram Bot API)
- PostgreSQL
- Drizzle ORM

## Status
Initial project setup. Core workflows are being implemented.

## Setup
1. Copy `.env.example` to `.env` and set `BOT_TOKEN` and `DATABASE_URL`.
2. Install dependencies with `npm install`.
3. Run migrations with `npm run db:migrate`.
4. Start locally with `npm run dev`.

Never commit `.env` or real bot tokens.
