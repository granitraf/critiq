# critiq

A daily writing game. Every 24 hours a new photograph goes up, the same one for everybody, and you get three minutes to write what it brings up: a story, a memory, a feeling. critiq records how each piece was written, so a reader can see it was typed by a person and not pasted in, and gives it a score out of 100.

What is here: the daily photo, the three-minute challenge with its results screens and score, the editor, paste tagging, the writing log, replay, the report with its process score, and a public share page. There is no sign-in yet: each browser is its own anonymous writer (see "Who you are"). There is no feed, profile, leaderboard or voting.

## Run it locally

You need Node 20.9 or newer (built and tested on Node 22).

```bash
cp .env.example .env     # the account settings: fill in BETTER_AUTH_SECRET. The database addresses go in .env.local
npm install              # also generates the database client
npm run db:setup         # creates the tables in the database (Postgres, on Supabase)
npm run dev              # http://localhost:3000
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Runs the test suite (paste rules, server checks, report maths, the challenge clock, the score and its penalties, never losing text) |
| `npm run lint` | Lints the code |
| `npm run build` then `npm start` | Production build and server |
| `npm run db:studio` | Opens a browser view of the database, accounts included |
| `node scripts/brand/make-brain.mjs` | Rebuilds the flat brain picture shown where WebGL is unavailable, `public/brain.png` (and an old caudate outline the page no longer shows), from `scripts/brand/brain-source.jpg` (see the notes at the top of that file) |
| `node scripts/photos/make-mosaic.mjs` | Rebuilds `public/photos/mosaic.jpg`, the square of every photo behind the home page. Run it after adding or removing photos |
| `node scripts/photos/make-web.mjs` | Rebuilds `public/photos/web.jpg`, the other background (every photo as a web, like a graph view), kept as a backup and not shown (add `--preview out.png` to see it sharp) |
| `node scripts/photos/import-photos.mjs` | Fetches any photo in its list that is missing and rewrites the photo list (keeping each photo's keywords) |
| `node scripts/words/build-words.mjs <folder>` | Rebuilds the English word list used for scoring (see "The score") |
| `CRITIQ_CHALLENGE_SECONDS=40 npm run dev` | Runs with a 40-second challenge instead of three minutes, for trying the whole thing out. Applies to any challenge whose clock has not started yet |

The database is Postgres on Supabase. Its two addresses, `DATABASE_URL` (pooled, for the running site) and `DIRECT_URL` (direct, for creating or changing tables), are in `.env.local`, which stays on your machine. `npm run db:setup` and `npm run db:studio` read that file; a bare `npx prisma …` does not. The earlier local-file database is still at `prisma/dev.db`, untouched and no longer used, and its old migrations are kept in `prisma/migrations-sqlite/` for reference.

To try things without touching real pieces, use a separate area (a Postgres "schema") in the same database: add `&schema=e2e` to the end of `DATABASE_URL` and `?schema=e2e` to the end of `DIRECT_URL` for that one command (`DATABASE_URL=… DIRECT_URL=… npx prisma migrate deploy`, then the same two in front of `npm run dev -- -p 3210`; stop the normal server first, as Next runs one dev server per folder). Remove it afterwards with `DROP SCHEMA "e2e" CASCADE`.

## Who you are

Nobody has to sign up to write. Each browser starts as an anonymous writer, and making an account keeps that writer's pieces safe and takes them to other devices.

### Without an account

- The first time a browser visits, `src/proxy.ts` gives it a random 32-character id in a cookie (`critiq_writer`), and that id is its writer. Pages can read cookies but not set them, so the proxy hands it out before anything renders and passes it on to the page being rendered.
- The cookie cannot be read by scripts on the page, is sent only to this site, is kept for 400 days (the most browsers allow), and is marked secure when the site is served over https.
- Every piece and every challenge belongs to a writer, and every page and API checks the piece belongs to whoever is asking. Another browser cannot open, change or see the results of your pieces; it can only read the public share page, without the edit link. Each writer gets one attempt at each day's photo.
- Clearing cookies, a private window, or another browser or device is a new writer with nothing in it. The id is the only key to an anonymous writer's pieces, so anyone who copies it from your browser can act as you.
- Before writer cookies everyone was one shared user, `local-user`. Its pieces go to the first browser that visits afterwards, and that user is then removed.

### Accounts

- Until there is an account, the home page shows "Create an account to save your progress!" in the bottom-left corner, in the link blue, giving a little shake every few seconds (it holds still when pointed at, and for anyone with "reduce motion" on). It leads to `/account`.
- Accounts are [Better Auth](https://www.better-auth.com) (`src/server/auth.ts`), with its four tables in our own database (`AuthUser`, `AuthSession`, `AuthAccount`, `AuthVerification`). Two ways in: **Google**, one click, which makes the account on the first sign-in; and **an email and a password** (at least 8 characters, stored hashed). The Google button only appears once `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set (see `.env.example` for where to get them). `BETTER_AUTH_SECRET` signs the sign-in cookies and must be set to a long random value in production; `BETTER_AUTH_URL` is the address the site is served from.
- An account never owns pieces itself: it is linked to a writer (`User.authUserId`). The first time an account signs in, the browser's anonymous writer becomes the account's writer, so everything written before signing up is kept. Signing in on another device that has anonymous pieces of its own brings those over too, except a piece for a day the account already has one for (one piece per day), which stays behind on that device.
- Signing out gives the browser a fresh anonymous writer, so the next person to use it does not see the account's pieces.
- Sign-ins last a year and renew themselves while in use. There is no "forgot my password" and no email check yet, because nothing here sends email; Google accounts don't need either.

`src/server/current-user.ts` is the one place that decides who is asking, for every page and API.

## The daily game

- **One photo a day.** The day changes at midnight Eastern Time (New York, so it follows daylight saving: 05:00 UTC in winter, 04:00 UTC in summer), one instant for the whole world, and the home page counts down to it. The photo for a day comes from a fixed shuffle of the list (`src/features/game/daily.ts`), so every photo is used once before any comes round again. To change when the day rolls over, change `GAME_TIME_ZONE` there. A date keeps the same photo it had when the day changed at midnight UTC.
- **One piece per person per day, and one attempt.** "Start writing" opens today's piece, creating it the first time. The database refuses a second one (a unique index on owner and day), so two tabs land on the same piece. A piece stores which photo it was written about, so changing the photo list later never changes an old piece.
- **Three minutes, then it is final.** See "The timed challenge" below. A finished piece can be read, replayed and shared, but not changed.
- **Yesterday's photo is gone.** You cannot start a piece for a day that has passed. A challenge started just before midnight Eastern Time still gets its full three minutes.
- **Blank pages** (no photo) still exist for anything else you want to write. They are not timed and not scored, and neither are photo pieces made before the challenge existed; those stay editable.
- **The photos** are 194 photographs from [Unsplash](https://unsplash.com), fetched through [Lorem Picsum](https://picsum.photos) and free to use under the Unsplash licence. They live in `public/photos` (1200x800, with a 360x240 copy in `thumb/`); the photographer and the original page for each are in `src/features/game/photos.json` and are shown beside the picture. To add or drop photos, edit the id list in `scripts/photos/import-photos.mjs` and run it. The order of days is a shuffle of that list, so changing the list reshuffles which photo falls on which future day.
- **The "why write" panel** on the home page shows five brain regions that work while you write, one at a time: the medial prefrontal cortex (violet), the hippocampus (green), the left inferior frontal gyrus or Broca's area (blue, left side only), the temporal poles (orange) and the dorsolateral prefrontal cortex (pink). A new one lights up every 5 seconds (`REGION_MS`), always, whether or not the mouse is on the box. The note under the text says where it is and what it does, beside a bar that changes to the region's colour; as the regions change, the old note fades out while the new one rises into its place. The key under the brain names all five; choosing a name jumps to it, and the cycle carries on from there. The text in this box does not lift on hover. The names, notes, colours and shapes (in MNI millimetres, nudged just enough to sit wholly inside the drawn model) are all in `src/features/brand/brain-regions.ts`, shared by the page (`BrainRegions.tsx`) and the 3D model. The brain is a 3D model that turns slowly (once every 36 seconds), drawn in WebGL with three.js (`src/features/brand/brain-scene.ts`, shown by `Brain3D.tsx`): two folded hemispheres, the cerebellum and the brainstem, built from numbers in the millimetres of the standard brain (MNI space), shaded and dithered to ink and white like the photograph it replaced. The regions are drawn through the brain as if it were glass, dithered in the same 4 x 4 pattern as the brain, in two tones of their colour, with a glow made of the same dots: a shell of light-coloured dots around the region, close together next to it and sparser further out, growing denser and brighter on a slow beat (`PULSE_SECONDS`, how far it reaches is `GLOW_REACH`). They fade in and out through the dot pattern too, in blocks of 2 x 2 dots so the shading stays even as they fade. three.js is only fetched when the brain is about to scroll into view, and the drawing stops while it is off screen. With "reduce motion" on it holds still, seen from the left, and the regions and notes switch without fading. Where WebGL is unavailable the old flat picture is shown instead (the dithered photograph `scripts/brand/brain-source.jpg`, made by `scripts/brand/make-brain.mjs`), still with the notes and key.

## The book

After 30 days of writing, the pieces become a printed, bound A5 book (148 × 210 mm), each photo on the left-hand page with the words it brought out facing it, and the writer's name on the cover.

- **The home page** has it under "Your book" ("30 entries, one book"), in two short lines: critiq lets you bring your stories to life in a book authored by you, a physical copy printed, bound and delivered to your door, and it unlocks after 30 entries. Then how far along the writer is: a line ("3 entries made. 27 more to go.") over 30 squares, one filled in for each entry (`BookDays` in `src/features/book/BookSpread.tsx`, also on the account page). Under them is an example: an open spread drawn to A5 proportions, a made-up piece ("Low tide") facing a real photo (`EXAMPLE` in `src/app/page.tsx`), dated today at the foot of the page ("Sat Dec 12", `formatFolio` in `src/features/game/daily.ts`), which links to the account page (or to making an account).
- **The account page** shows the writer's own book: the spread with their latest piece (or today's photo facing an empty page, before there is one), the book's numbers (the format, pages so far, days written out of 30, words, and how much was typed by hand), and the same line and 30 squares as the home page, one filled in for each entry. The spread and the numbers are `BookSpread` and `BookProgress` in `src/features/book/BookSpread.tsx`.

A day counts when it has a daily piece with at least one word. Pages are worked out in `bookStats` (`src/features/book/book.ts`, tested in `tests/book.test.ts`): four pages of front matter, then for each piece its photo on a left-hand page and its text facing it, about 280 words to a page, with a blank page added where needed so the next photo also starts on the left.

Ordering is not built yet: the plan is a print-on-demand service such as Lulu. The number of days, the format, the words to a page and the front pages are at the top of `src/features/book/book.ts`.

## The timed challenge

- **The clock starts on the first keystroke in the body** of the piece. Looking at the photo, typing a title or clicking into the page does not start it. The length is one number, `CHALLENGE.durationMs` in `src/features/game/clock.ts` (three minutes); the home page, the editor and the results all read it from there. Changing it changes every challenge whose clock has not started yet; one already running keeps the length it started with.
- **The page:** the photo comes first, large and in the middle, with the title and the writing under it. It is as big as fits without pushing the title and first line out of view (`.editor-photo` in `globals.css`).
- **The moving pictures under "What critiq does":** each of the six steps on the home page has a short looping scene under its paragraph: small Mac-style browser windows acting the step out, floating over the page with nothing behind them (`src/features/demo/Demo.tsx`, styles under `.demo` in `globals.css`). 01 the photo reel landing, the view closing in on the clock, then typing and the countdown; 02 typing and a correction, logged line by line in a "record" window and locked; 03 text copied from a chat with an AI and pasted into critiq, landing in the orange highlight; 04 an eye that follows the pointer as the writer switches tabs, counting the seconds away; 05 the six parts of the score filling in to a total; 06 the results one screen at a time. They are drawn, not filmed: each scene is a function of the time since its loop began, so there are no video files, no player, no sound, and nothing that can be paused, pointed at or clicked. A scene plays only while it is on screen and starts again at its end; with "reduce motion" on it shows one still frame. To retime or reword a scene, edit its function and its entry in `SCENES`.
- **Pages for accounts:** signed in, the list down the left of the home page is the pages instead of the home page's sections: Home, Archive (`/archive`: every piece as a list, square, web or calendar), Book builder (`/book`: progress toward the 30 entries, the latest spread, three drawn covers, and a disabled "Order your book" button where the Lulu ordering will start) and Ranking (`/ranking`: the writer's average over their latest 10 scored pieces, their place, and that average marked on bars of every writer's; sums in `src/features/ranking/ranking.ts`). Each sends anyone without an account to `/account`. The shared frame and the list are in `src/features/site/SiteNav.tsx`. The account page now only holds who is signed in, sign out, and links to the three.
- **"Your writing" without an account:** the home page shows only the two latest pieces (`GUEST_PIECES` in `src/app/page.tsx`), then "…more" (to the account page) when there are more, then a seventh moving picture, `archive`, in which twelve photos rearrange themselves from a grid into a mind map and then a list (each photo straight after its title, measured from the rows), followed by a ranking tab: an average score over the last ten pieces on a rough bell curve of everyone's. Under it is a line asking for an account. Signed in, the section is the full list and none of the rest. The ranking exists only in this picture so far: nothing on the site works one out yet.
- **Today's photo on the home page:** until you have begun today's piece the photo is blurred (`.photo-veil`) with the start button on top of it; once begun it is shown clear with the button below. Under it is how many people have begun a piece today (`countPlayers` in `src/features/game/challenge.ts`).
- **The photo reel:** pressing "Start writing" (or "Write today's photo") on a piece whose clock has not started opens it with a slot-machine reel first (`src/features/game/PhotoReel.tsx`): 26 other photos spin down through the photo frame, clicking as each one passes, slow down, swing a little past and settle on today's photo with a two-note ding and a blue ring. Then the reel fades and the page rises in. It takes about five seconds; a click or any key skips ahead (keys pressed during it never reach the page). The sounds are made in the browser (`reel-sound.ts`), so there are no sound files. It plays once: the start button opens the piece with `?spin=1`, which is taken off the address straight away, so reloading or coming back goes straight to the page, and it never plays once the clock is running or with "reduce motion" on. The photos it spins past come with the document (`reel` in `src/app/api/documents/[id]/route.ts`), in a fresh random order each time.
- **The timer** is a big clock in the top-right corner: big digits in a box, with a thin line under the editor bar that fills as the time goes. Before the first keystroke the digits are grey; while it runs they are black; for the last 30 seconds the clock turns over, white on black, and the line turns blue. It changes once and never flashes or makes a sound, and with "reduce motion" switched on nothing moves. "Complete" sits beside it. At zero the editor locks and the piece completes itself.
- **The server owns the clock.** It records the start when the first edit reaches it, and the deadline is that plus the length. The browser's timer is only a display: reload the page and it picks up from the server's time left. Edits that arrive after the deadline (plus five seconds' grace for the last save in flight) are refused, and the server records the completion. A piece nobody comes back to is completed by the server the next time anything asks about it, ten minutes after its deadline.
- **Writing typed while offline is the one exception.** If the connection drops and the timer runs out, the editor still locks at zero and the unsent writing is sent when the connection returns. The server cannot time that writing itself, so it goes by the browser's own timestamps: anything stamped within the time allowed after the first keystroke is accepted, anything later is refused. The result is then marked "arrived late" on its card, because its timing rests on the browser's word.
- **One attempt.** Opening today's piece again after finishing leads to its results. The server refuses any further edit or change of title (HTTP 423).
- **The rules of the provenance log all still apply**: pasted text is marked, the server rejects stripped marks, and so on.

### Nothing typed is lost

- Every keystroke is held in the browser until the server confirms it, and is also written to the browser's own storage (`localStorage`, key `critiq:backup:<id>`) a quarter of a second after it is typed: the unsent log items, and the whole text as it stood on screen.
- If the server cannot be reached, the same batch is sent again (same id, so it can never be applied twice) with growing waits, for as long as it takes. The bar says "Offline. Will retry"; typing carries on.
- If the tab is closed or crashes with writing unsent, opening the piece again puts it back keystroke by keystroke, with the original timestamps, so it still counts as typed. This works for blank pages too.
- If the server will not take an edit at all (a broken rule, or the document changed in another tab), the editor locks, the text stays on the page with a "Copy my text" button, and the backup is kept. After a reload, the server's version is shown and the part that could not be saved is shown beside it under "Kept in this browser" until you discard it. It cannot be put back as typed text, because the log on the server is the record; pasting it back in counts as pasted.
- No error ever clears or resets the editor.

### The results

Finishing leads to eleven screens, one thing on each: the photo and your title or first line, words and time used, typed against pasted, focus, the rhythm of the three minutes as a line of bars, revision, the ending, vocabulary and your least common word, how many of the photo's own words you used, originality, and the score with its breakdown. Click, tap, or use the arrow keys, Space or Enter to move on; the dots jump to a screen; "skip to the summary" or Escape goes to the end. Then one card with every number and three things to do: watch the replay, read the piece, or wait for the next photo. The home page shows today's score and links back to the card (`/d/<id>/results`).

## The score

One module, `src/features/game/scoring.ts`, pure, with every weight and penalty in one object, `GAME_SCORING`. The measurements it scores come from `src/features/game/metrics.ts`, which counts things in the writing log and the finished text. No AI model grades anything. This is separate from the process score in `provenance/score.ts`.

| Part | Points | What earns them |
|---|---|---|
| Flow | 20 | Typing in most ten-second stretches of the clock (85% or more is full marks), less up to 40% if the output came in a few big bursts. Judged over at least two minutes, so finishing in thirty seconds is not "steady" |
| Revision | 15 | Each burst of deleting (1) and each return to earlier text to change it (2), up to 6. More earns nothing, so deleting for show is pointless |
| Finish | 15 | Ending on a complete sentence and pressing Complete before the clock runs out. A complete sentence when the clock stops is worth half; pressing Complete mid-sentence a quarter |
| Vocabulary | 15 | The share of different words, measured in a sliding window of 40 words so long pieces are not marked down. 60% earns nothing, 82% full marks |
| Photo use | 15 | How many of the photo's keywords appear, in any form ("shadows", "shadowed"). Three is full marks |
| Originality | 20 | "More original than X% of pieces on this photo": each piece is compared with the others by shared words, pairs of words and runs of three, and ranked. With fewer than five earlier pieces it says "not enough pieces yet to compare" and its 20 points are shared among the other parts in proportion |

**Penalties.** The rules of the game are no pasting and no leaving the page.

- One small offence halves the score: 15 pasted characters or fewer, or leaving once for three seconds or less.
- Anything more caps the score at 10 out of 100: more pasting, a longer or second absence, or one small offence of each kind.
- Pasted text counts even if it was deleted again. Reloading the page, or closing and reopening it, counts as leaving.
- The penalty is shown on the screen it belongs to (typed/pasted, or focus) as a rule of the game, and again under the final score.
- All the thresholds are in `GAME_SCORING.penalties`.

**Why counting is enough to keep nonsense out.** Each count on its own could be gamed, so the whole score is scaled by three checks that a real piece passes without noticing (`GAME_SCORING.prose`):

- fewer than 40 words scales the score in proportion, so three good words are not a piece;
- the share of words found in an English word list must be over 80% (below 50% scores nothing), so keyboard mashing scores nothing however "varied" it is;
- about a fifth of the words must be the small words that hold sentences together (the, of, and), so a list of rare words, or the photo's keywords typed over and over, scores nothing.

A capitalised word in the middle of a sentence that is not in the list is taken for a name and counts neither way. Repeating a sentence to pad the length gains nothing: vocabulary drops and the other counts do not rise. `tests/metrics.test.ts` has a test for each of these.

**The word list** is [SCOWL](http://wordlist.aspell.net) (sizes 10 to 70, about 115,000 words), from the `wordlist-english` package; its licence is in `scripts/words/SCOWL-Copyright.txt`. It is used for two things: whether a word is a word, and how common it is (for "most unusual word"). It is about a megabyte and is only ever loaded on the server.

**Photo keywords** are 7 to 9 plain words for each photo, in `src/features/game/photos.json`, written by looking at each photo. Edit them there; the import script keeps them.

**What is saved.** Each challenge has a row in the `Challenge` table: the piece, the writer, the photo, the day, when the clock started and stopped, how it ended, whether any of it arrived late, the title and text as finished, every measurement (`metrics`, JSON), the score breakdown (`breakdown`, JSON) and the score. It is indexed by photo, by day and score, and by writer, which is what a leaderboard or voting would read. Neither is built.

## How it works

**The browser never saves a document.** It sends a stream of small log items: each edit as ProseMirror steps plus how it got there (typing, paste, drop, undo), and each cursor jump, copy, and window leave or return. The server replays the edits on its own copy of the document, with its own copy of the schema, and stores the result. The log is the source of truth; the stored document is derived from it, and so is the replay.

**Pasted text is marked, and the mark cannot be removed through the app.**

1. Pasted or dropped content is marked before it is inserted, in the same edit, so the undo history never holds an unmarked copy.
2. The mark has no command, shortcut or toolbar button. No other formatting in the schema can replace it (inline code and code blocks, which would, do not exist). Links sit alongside the mark; adding or removing a link never touches it.
3. An editor-level guard checks every change before it applies: any pasted character that survives the change must still be marked, or the whole change is refused. This covers the toolbar, shortcuts, clear formatting, and code run from the console.
4. Text typed inside or next to pasted text is not marked.
5. Text cut or copied inside the editor keeps the status each character had. The server keeps its own record of what was copied and compares.
6. Text that arrives in one chunk of more than 40 characters without a paste event (phone-keyboard clipboard, dictation, text expanders, scripts) is marked as pasted. So is pasted text that is deleted and immediately re-inserted.
7. The server runs the same rules on every batch and rejects it (HTTP 422) if a mark was stripped, a paste arrived unmarked, or a large unmarked chunk arrived as "typing". The editor then locks until reloaded.

**The log is append-only.** The app has no code path that updates or deletes an event, and database triggers refuse both.

## Where things live

```
prisma/                      database schema and migrations
src/app/                     pages and API routes (thin; logic lives in features/)
  page.tsx                   home: today's photo, why write, how it works, your writing, your book
  d/[id]/                    the editor
  d/[id]/results/            the results screens and summary card for a finished challenge
  v/[shareId]/               public read-only page, and /replay
  api/documents/[id]/        load, rename, /events (append log), /report, /complete (finish a challenge)
  api/share/[shareId]/       public replay data
src/features/
  provenance/                the core. No UI framework, shared by browser and server
    pasted-mark.ts           the mark
    schema.ts                the one document schema
    rules.ts                 pure rules about pasted text
    guard.ts                 editor-side enforcement (ProseMirror plugin)
    server/apply.ts          server-side enforcement
    report.ts                the provenance report
    score.ts                 the process score (all tunable numbers in SCORING)
  editor/                    editor screen, toolbar (formatting, link, word count), recorder,
                             sync.ts (autosave, retries) and backup.ts (the copy kept in the browser)
  replay/                    timeline builder and player
  documents/                 database access, read-only renderer
  game/                      the daily game: daily.ts (which photo on which day), today.ts (the server's "now"),
                             Photo.tsx (grain and dither), Countdown.tsx, RailNav.tsx, photos.json, actions.ts
                             the challenge: clock.ts (the rules of the clock, pure), challenge.ts (the server side:
                             completing and storing), ChallengeTimer.tsx, metrics.ts (what is measured, pure),
                             scoring.ts (the score, pure), text.ts (word counting), words.json + lexicon.server.ts
                             (the word list), Results.tsx (the eleven screens and the card)
  brand/                     Brand.tsx (the text logo and the flat brain), Brain3D.tsx + brain-scene.ts (the 3D brain), brain-regions.ts + BrainRegions.tsx (the five regions), brain.ts (generated by scripts/brand/make-brain.mjs), Type.tsx (headings)
  book/                      book.ts (the book's sums, pure), BookSpread.tsx (the spread and the progress figures)
  archive/                   Archive.tsx (the account page's four views), terms.ts (what links two pieces)
  web/                       graph.ts (linking by shared words and the web layout, pure; also used by scripts/photos/make-web.mjs)
src/proxy.ts                 gives each browser its writer cookie
src/server/                  database client, writer.ts (the writer id and its cookie), auth.ts (accounts), current-user.ts (who is asking)
tests/                       paste rules, server checks, report maths, the book's pages, the daily photo and the photo treatment,
                             the challenge clock, the measurements, the score and penalties, never losing text, writer cookies
public/photos/               the game's photographs
scripts/                     brand/ (draws the marks), photos/ (imports the photographs), words/ (builds the word list)
```

Later features have a place to go: `src/features/feed`, `src/features/profiles`, and a leaderboard or voting on top of the `Challenge` table. Every document already belongs to a writer, writers can have accounts, and `src/server/current-user.ts` is the single place that decides who is asking.

## Look and type

- **Interface:** plain Helvetica Neue on a white page, set large and tightly tracked: `-0.05em` for running text, `-0.075em` for the logo and the biggest type (set on `body` and the type classes in `src/app/globals.css`). The writing itself is Helvetica Neue too, in the editor, the replay and the public page: titles bold and tight like headings, running text tracked a little less tightly (`-0.03em`) so long passages stay easy to read. There is no choice of typeface and no web fonts are loaded. Helvetica Neue is a licensed font, so the app asks for it by name instead of shipping it: it shows on every Mac, iPhone and iPad, and other devices get the nearest match (Helvetica, Arial).
- **Body text:** paragraphs of running text on the home and account pages lift onto white with a drop shadow when pointed at, like the rows of "Your writing" (`.lift` in the CSS; the white is drawn behind the text, so nothing moves sideways). One-line notes, captions and small print do not.
- **Logo:** the word "critiq" in bold Helvetica Neue (`Logo` in `src/features/brand/Brand.tsx`, `.logo` in the CSS). On the home page it has "pronounced /crit-ik/" under it in small grey, starting exactly under the ink of the "c", typed out with a blinking caret each time the page loads (`src/features/brand/Pronounced.tsx`, `.pronounce` in the CSS; already typed for anyone with "reduce motion" on). The tab icon, `src/app/icon.svg`, is a bold "c" written by hand.
- **Headers:** medium weight, large and close-set. Use the `Heading` component in `src/features/brand/Type.tsx`; `size` is `xl`, `lg`, `md` or `sm`.
- **Home page:** on wide screens the logo, the sections, "Write today's photo" and "Log in" are stacked large down the left ("Log in" opens the account page on its sign-in form, `/account?mode=sign-in`, and becomes "Your account" once signed in), and the date and photo number sit top right. Behind the page, held still in the middle of the window, is every photo in the game as a small square, laid out in one big square and blurred (`.home-mosaic`, from `public/photos/mosaic.jpg`; rebuild it with `node scripts/photos/make-mosaic.mjs`). A second background is kept as a backup: every photo as a web, like a note-taking app's graph view, each photo a small card joined by thin lines to the photos it shares its rarest keywords with, each line labelled with the word (`.home-web`, from `public/photos/web.jpg`, made by `node scripts/photos/make-web.mjs`). Set `HOME_BACKGROUND` in `src/app/page.tsx` to `"web"` to show it instead. Below 1120px the sections become one line under the logo.
- **Archive (account page):** everything a writer has written, four ways, chosen by the tabs and kept in the address (`/account?view=web`): **List** (the same rows as "Your writing"), **Square** (a grid of square photos), **Web** (their pieces as cards joined by the words they share: their photos' keywords and the telling words of their text, `src/features/archive/terms.ts`) and **Calendar** (a month at a time, each written day showing its photo). The web layout is the same code as the home background, `src/features/web/graph.ts`, tested in `tests/web.test.ts`.
- **Photos:** every photo goes through the same treatment so they look like one set: the colour is pulled back a little, the darkest and lightest tones are pulled in, grain is added, and the result is dithered down to a few tones per channel. It is drawn in the browser at one cell per CSS pixel (`treat` in `src/features/game/Photo.tsx`), not baked into the files. Each photo sits in a thin blue frame (`--color-frame`). Photographers are no longer credited beside the pictures; the footer says the photos are from Unsplash.
- **Your writing:** one row per piece: the title in bold, its photo about the height of the title, then the day ("Sat 12 Dec"), the words and how much was typed, in grey. Pointed at, the whole row lifts onto white with a drop shadow (`.writing-row`).
- **Blue:** links, buttons' wipe and every other blue accent are Apple's system blue, the blue of an iMessage bubble (`--color-link: #007aff`); the frame round a photo is a lighter tint of it (`--color-frame`).
- **Boxes and buttons:** flat, with no shadows. Buttons (`.btn`) are ink blocks that link blue wipes across from the left when pointed at; `.btn-go` adds an arrow that slides forward, for buttons that take you onward. The only dither left in the interface is in the photos and the brain.
- The title is a setting of the document, saved on its own and not part of the writing log. (The `font` column in the database is left over from when documents could choose a typeface, and is no longer used.)

## Tuning

- **Challenge length and clock:** the `CHALLENGE` object in `src/features/game/clock.ts`: the length, the grace after the deadline, how far back the start may be set, when an unfinished piece is closed by the server, and how long the "last stretch" of the timer is. Covered by `tests/clock.test.ts`.
- **Game score:** the `GAME_SCORING` object in `src/features/game/scoring.ts`: the six weights, what counts as full marks for each part, the "is it writing" checks, and the penalties. Covered by `tests/scoring.test.ts` and `tests/metrics.test.ts`. Changing it does not rescore finished pieces; their breakdown is stored with them.
- **Process score:** `src/features/provenance/score.ts`. Weights and thresholds are in the `SCORING` object. The module is pure (events in, score out) and covered by `tests/report.test.ts`.
- **Bulk-insert threshold:** `BULK_THRESHOLD` in `src/features/provenance/rules.ts` (40 characters).
- **Idle and pause limits for the report:** `REPORT` in `src/features/provenance/report.ts`.
- **Photo look:** the `LOOK` object at the top of `src/features/game/Photo.tsx`: `desaturate`, `black` and `white` (the tone range), `grain`, and `levels` (fewer levels gives a more visible dither; 256 turns it off). Covered by `tests/daily.test.ts`.
- **Background mosaic:** tile size, gap and JPEG quality are at the top of `scripts/photos/make-mosaic.mjs`; how big, how blurred and how faint it shows is `.home-mosaic` in `src/app/globals.css`. The backup web: the canvas size, card sizes and spacing are at the top of `scripts/photos/make-web.mjs` (how many partners each photo keeps is the `2` passed to `linkByTerms`), and how it shows is `.home-web`.
- **Brain and regions:** the five regions (names, notes, colours and shapes) are in `src/features/brand/brain-regions.ts`, with how long each stays lit (`REGION_MS`). The 3D model is `src/features/brand/brain-scene.ts`: how fast it turns (`TURN_SECONDS`), the size of the dither cells (`CELL`), how fast regions fade (`FADE`), the glow's beat and reach (`PULSE_SECONDS`, `GLOW_REACH`), the shape of the hemispheres and folds (`hemisphere`), and how a region is drawn (`regionMaterial`). The flat fallback picture is still made by `scripts/brand/make-brain.mjs`.

## Known ways a document can still be faked

critiq proves text was not pasted through the editor. It cannot prove where the words came from.

1. **Retyping.** Reading an AI answer on another screen and typing it out by hand produces a fully "typed" document. The process score flags the tidy, start-to-finish pattern, but a patient person who adds pauses and edits will pass.
2. **A fake client.** A script can skip the editor and send the server invented keystrokes with human-looking timing. The server checks that edits are consistent, not that a person made them. Logins will not fix this; it needs signals the client cannot forge cheaply.
3. **Keystroke injectors.** Macro tools, automation software or USB devices that "type" text into the real editor look like typing. Very fast typing is flagged, but an injector can be slowed down.
4. **Small chunks.** Anything under the 40-character threshold that arrives without a paste event counts as typed: text-expander snippets, phone-keyboard clipboard chips, word suggestions, short dictated phrases.
5. **Dictation** counts as typed when it arrives in short pieces and as pasted when it arrives in long ones.
6. **Undo and redo are trusted.** The real editor cannot abuse this, but a tampered client could label an insertion as "redo" and the server would not check it against earlier history.
7. **Clocks.** Timestamps come from the browser. The server stops them running backwards or into the future, but a fake client can drip events in at a believable pace.
8. **What the writer was looking at.** Focus tracking sees the window losing focus. It does not see a second monitor, a phone, or a window placed side by side and read without clicking.
9. **Writing tools in the browser.** Grammar and rewriting extensions that change text a few characters at a time look like typing.
10. **The title** is a plain field and is not covered by any of this. Neither is the address behind a link: pasting an address into the link field is not counted as pasted text (the visible words of the link are tracked like any others).
11. **The game score measures effort and shape, not quality.** It counts steadiness, revision, range of words, the photo's words and difference from other pieces. A dull piece that does all of that scores well, and a brilliant one written in one burst scores worse. Someone who knows the rules can aim at them: learn the photo's keywords from the results screen (useless the same day, since there is one attempt, but photos come round again), or delete and retype a few times for the revision points.
12. **The challenge clock for offline writing.** Writing that arrives after the deadline is judged by the browser's timestamps. A fake client could write for an hour, stamp it all inside three minutes and send it late. The result is marked "arrived late", which is all the server can honestly say about it.
13. **Leaving the page** is only what the browser reports: the window losing focus or the tab being hidden. Clicking the address bar or a browser dialog counts as leaving; reading a phone does not.
14. **Originality needs other writers.** With one local user it will say "not enough pieces yet" until the same photo has come round five times, and then it compares you with yourself.
15. **No sign-in.** A writer is a cookie. Anyone can make as many writers as they like (a private window is a fresh one), so one person can have as many attempts at a photo as they have browsers, and a leaderboard built on this could be stuffed. Whoever runs the server can edit the database file directly (including dropping the append-only triggers). The proof is only as trustworthy as the machine hosting it.

## Not yet tested

Everything above was exercised in desktop Chrome, and the challenge also at phone width in Chrome's phone mode (a full timed run, going offline at the end of the timer, closing the tab while offline, reloading mid-challenge, each penalty, and the results screens). Accounts were tested with email and password (making one, signing out, a wrong password, an email already in use, and signing in on a second browser that brought its own piece over); signing in with Google has not been tried, because it needs a Google OAuth client. Safari, Firefox, and real phone keyboards (iOS, Android, IME input for languages such as Japanese or Chinese) have not been tested. On phones, a character typed directly inside a pasted passage can stay highlighted until the word is finished.
