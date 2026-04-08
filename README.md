# 🚀 Todo Web App (Firebase Auth + Firestore)

A clean and modern Todo web application built with Firebase authentication and Firestore database.

---

## ✨ Features

### 🔐 Authentication

* Email & Password authentication
* Separate **Sign In** and **Create Account** pages
* Strong signup validation:

  * Email format validation
  * Phone number normalization (international format)
  * Password strength meter (weak / medium / strong)
  * Suggestions for stronger passwords
* Show / Hide password toggle
* After signup → redirected to login

---

### 📝 Todo Management

* Add todos with due date & time
* Edit todo (title + due date)
* Mark as complete / incomplete
* Delete todos
* Clear completed todos
* Filter:

  * All
  * Active
  * Completed
* Live counters for active & completed tasks

---

### 🔔 Smart Reminder (Free Mode)

* Notifies user **10 minutes before due time**
* Uses browser notifications (no backend needed)
* Alert fallback if notifications are disabled
* Prevents duplicate alerts using local storage
* Works while app is open in browser

---

## 🛠 Tech Stack

* HTML, CSS, JavaScript (Vanilla)
* Firebase Authentication (Email/Password)
* Cloud Firestore (per-user data storage)
* Firebase Hosting (optional deployment)

---

## 📁 Project Structure

```txt
todo-webapp/
  index.html
  styles.css
  app.js
  firebase-config.js
  firebase.json
  firestore.rules
  functions/
    index.js
    package.json
    .env.example
  .gitignore
  README.md
```

---

## ⚙️ Setup Instructions

### 1️⃣ Clone Repository

```bash
git clone https://github.com/Gurudinesh2723/todo-webapp.git
cd todo-webapp
```

---

### 2️⃣ Create Firebase Project

Go to Firebase Console and:

* Create / Select a project
* Enable **Authentication → Email/Password**
* Enable **Firestore Database**

---

### 3️⃣ Add Firebase Config

Create a file:

```txt
firebase-config.js
```

Add your config:

```js
window.firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};
```

⚠️ This file is ignored from Git for security.

---

### 4️⃣ Firestore Rules

Add this to your Firestore rules:

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    match /users/{userId}/todos/{todoId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }

    match /profiles/{profileId} {
      allow read, write: if request.auth != null && request.auth.uid == profileId;
    }
  }
}
```

---

## ▶️ Run Locally

You can run the app using any static server.

Example:

* Open project in VS Code
* Run with **Live Server**
* Open in browser

---

## ☁️ Deploy to Firebase Hosting

```bash
npm install -g firebase-tools
firebase login
firebase init
firebase deploy
```

---

## 🔔 Reminder Behavior

* Triggers when task enters **10-minute window**
* Requires browser tab to be open
* Uses notification permission
* Falls back to alert if blocked

---

## ❗ About SMS Notifications

SMS reminders (Twilio + Firebase Functions) are possible but require:

* Firebase Blaze Plan (billing)
* Cloud Functions deployment
* Twilio account & credentials

👉 Current version is **100% free** (no billing required)

---

## 🛠 Future Enhancements

* PWA (Progressive Web App)
* Push notifications
* Recurring tasks
* Shared task lists
* Advanced reminder settings

---

## 📄 License

MIT License

---

## 👨‍💻 Author

**Chintakunta Guru Dinesh Reddy**
GitHub: https://github.com/Gurudinesh2723

---
