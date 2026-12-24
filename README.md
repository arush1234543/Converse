# Converse

A real-time chat app with calls, files and an AI assistant. React, Tailwind,
Three.js, GSAP and Lenis on the front; Express, Socket.IO and MongoDB on the
back.

## Features

**Chats**
- Direct messages and groups with admins, a description and an invite link
- Reply, edit, delete, react, pin, forward and search
- Polls, `@mentions` and admin announcements
- Typing indicator, delivery and read receipts, unread counts
- Mute, archive, clear or delete a chat

**Files and calls**
- Pictures, videos, audio and documents
- Voice messages, with transcripts
- Voice and video calls with screen sharing, for up to 6 people

**AI assistant** (needs a Groq key)
- A private chat with replies that stream in
- Summarise a chat, ask questions about it, or catch up on unread messages
- Suggested replies, grammar and tone rewrites, and translation

**Account**
- Sign up with an emailed 6-digit code, reset a forgotten password, log out one
  device or all of them
- Profile, username and status (available, away, busy or invisible)
- Notifications in the app and, if you allow them, on the desktop
- Light and dark themes in black, grey and white; works on phones
- Optional filtering of abusive messages, plus name moderation (Groq)

## Run it on your computer

You need Node.js 20.19 or newer and a MongoDB database (installed locally, or a
free MongoDB Atlas cluster).

Start the server:

```bash
cd "Chat App/Backend"
cp .env.example .env    # then set MONGO_URI and the two JWT secrets
npm install
npm run dev
```

In a second terminal, start the web app:

```bash
cd "Chat App/Frontend"
npm install
npm run dev
```

Open http://localhost:5173. To try two people chatting or calling, open the
second account in a private window.

Without a Resend key, sign-up codes are printed in the server terminal. Without
a Groq key, chat works but the AI features and transcripts are unavailable.

The web app expects the server on port 3000. If you change `PORT`, change
`vite.config.js` too.

## Calls

Browsers only allow the camera, microphone and screen sharing on `localhost` or
over HTTPS, so opening the app from another device by IP address over plain
HTTP will not work for calls or voice messages.

Calls connect directly between browsers. The default setup uses a public STUN
server, which is not enough for some mobile and office networks. For those, add
a TURN server with `ICE_SERVERS` (see `.env.example`).

## Deploy it

One server can run everything, because the backend serves the built frontend:

```bash
cd "Chat App/Frontend" && npm install && npm run build
cd ../Backend && npm install && npm start
```

In production set `NODE_ENV=production`, along with `RESEND_API_KEY`,
`EMAIL_FROM` and `GROQ_API_KEY`. The server must be reached over HTTPS.

- Online status and live calls are kept in memory, so run a single instance.
- Files are stored in MongoDB and count towards your database size.
- All settings are listed in `Chat App/Backend/.env.example`.

To host the frontend somewhere else, build it with `VITE_API_URL` (ending in
`/api`) and `VITE_SOCKET_URL`, and set `FRONTEND_URL` on the server. If the two
are on different sites, also set `COOKIE_SAMESITE=none`.

## Privacy

Messages are not end-to-end encrypted: the server stores them and can read them.
When someone uses an AI feature, the text it needs is sent to Groq, and so is
the audio of a voice message being transcribed. Message filtering and name
moderation send text to Groq as well.

## Tests

```bash
cd "Chat App/Backend" && npm test     # downloads a MongoDB binary the first time
cd "Chat App/Frontend" && npm test && npm run lint
```
