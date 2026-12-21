# JEE & NEET Syllabus Tracker

A browser-based syllabus and preparation progress tracker for students preparing for **JEE** and **NEET**. It helps you organise your subject-wise preparation, see how much of the syllabus you have covered, and identify topics that need more attention.

## What the site does

- Track preparation separately for JEE and NEET.
- Mark topics by preparation status, such as **Unexplored**, **Focus Needed**, **Developing**, and **Mastered**.
- View your progress through the dashboard and topic-wise syllabus sections.
- Choose your exam stream and target year in Preferences.
- Switch between light and dark themes.
- Export your progress as a JSON backup and import it later.

## Storage and Firebase status

**Firebase has been discontinued.** This version of the project does not use Firebase for authentication, database storage, or cloud synchronisation.

Progress and preferences are now saved in the browser's **localStorage**. This means:

- Your data stays in the browser and on the device where you use the site.
- There is no account system or automatic cloud sync.
- Data is not automatically shared between browsers or devices.
- Clearing the browser's site data can erase your saved progress.

Use the built-in **Export** option to download a JSON backup periodically. You can use **Import** to restore a backup in the tracker.

## Public repository and reuse

This repository is public. You can explore the source code, fork the repository, and use it as a starting point for your own syllabus tracker or other student-project ideas. You can customise the subjects, topics, interface, and tracking logic to suit your project.

## Run locally

The project uses Vite.

1. Install [Node.js](https://nodejs.org/).
2. Clone or download this repository.
3. Open a terminal in the project directory and install dependencies:

   ```bash
   npm install
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

5. Open the local URL printed by Vite in your browser.

To create a production build:

```bash
npm run build
```

To preview the production build locally:

```bash
npm run preview
```

## Important note

Because this version uses browser localStorage rather than a remote database, saved progress belongs to the browser profile and origin in which it was created. Export a backup before clearing browser data or moving to another device.
