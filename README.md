# Todo (Firebase) with Email + SMS Reminders

This is a multi-user Todo web app (email/password login) with due date/time and scheduled reminders:
- **Morning (8:00 AM Asia/Kolkata)**: prompts users to create todo lists
- **Night (8:00 PM Asia/Kolkata)**: sends a reminder if they still have **active** todos (`completed == false`)

## What “active todo” means
An active todo is any todo where:
- `completed == false`

Due date/time is stored as `dueAt` (milliseconds since epoch).

## Setup
1. Create a Firebase project.
2. Enable **Email/Password** authentication.
3. Create a **Firestore database**.
4. Add the Firestore rules from `firestore.rules`.
5. Create `firebase-config.js` (locally) next to `index.html` and paste your Firebase config.
   - This file is ignored by git (`.gitignore`) so you don’t commit secrets.
6. Create the Cloud Functions environment variables (for reminders):
   - `SENDGRID_API_KEY`
   - `SENDGRID_FROM_EMAIL`
   - `TWILIO_ACCOUNT_SID`
   - `TWILIO_AUTH_TOKEN`
   - `TWILIO_FROM_PHONE`

## Deploy
```bash
firebase deploy --only functions,firestore:rules,hosting
```

## Data model
- `users/{uid}/todos/{todoId}`
  - `title: string`
  - `dueAt: number` (ms)
  - `completed: boolean`
  - `createdAt: number`
- `profiles/{uid}`
  - `email: string`
  - `phoneNumber: string` (E.164 preferred, e.g. +15551234567)

