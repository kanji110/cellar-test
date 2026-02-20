# Cellar Supplies Tracker

Small React + Node web app for tracking cellar inventory with simple password authentication.

## Structure

- `Backend/api/` contains API route definitions
- `Backend/controller/` contains route controller handlers
- `Backend/` contains server bootstrap and persistent data file
- `Frontend/` contains the React source and web assets

## Features

- Add supply items (example: `Canned beans`)
- Increase/decrease counts with `+` and `-`
- Remove all items with one action
- Shared backend state so multiple devices stay in sync
- Single password authentication (no user accounts)
- PWA support with offline shell caching and queued count adjustments
- React frontend bundled with esbuild

## Run

1. Install dependencies:

```bash
npm install
```

2. Set a password:

```bash
set CELLAR_PASSWORD=your-strong-password
```

3. Start:

```bash
npm start
```

- `npm start` builds the React frontend and then starts the server.

4. Open:

```text
http://localhost:3000
```

For phone/tablet access on the same network, use your computer's LAN IP:

```text
http://<your-computer-ip>:3000
```

## Notes

- Data is stored in `Backend/data/cellar.json`.
- The default password is `change-me` if `CELLAR_PASSWORD` is not set.
- Adjustments made while offline are queued in the browser and synced when connection returns.
- Adding new item names requires an active connection.
