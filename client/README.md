# CivicPulse client

React and Vite workspace for citizen reporting, officer response, and city administrations.

## Run locally

```sh
npm install
npm run dev
```

The client defaults to `http://localhost:5000/api/v1` for the API and derives the Socket.IO URL from it. Set `VITE_API_URL` and optionally `VITE_SOCKET_URL` in a local `.env` file when your server runs elsewhere.

## Main routes

- Public: `/`, `/heatmap`, `/leaderboard`
- Account: `/login`, `/register`
- Citizen: `/citizen`, `/citizen/issues`, `/citizen/report`
- Officer: `/officer`
- Administration: `/admin` and its people, categories, wards, departments, rules, escalations, and audit pages

Issue detail pages require a signed-in reporter, assigned officer, or administrator. Map tiles use OpenStreetMap. The priority checkout requires the server’s Razorpay configuration.
