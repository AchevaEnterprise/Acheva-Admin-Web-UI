# acheva-admin-WEB-UI — Admin Console

Angular 20 · standalone · signals · SCSS · `ng serve --port 4300`
API base: `src/environments/environment.ts` → `BASE_URL`.

Auth is admin-only (`POST /auth/admins/login`), stored under
`acheva-admin-token` / `acheva-admin-account` in localStorage. Admins are
**global Acheva staff** — the `Admin` schema carries no `school`, which is what
lets the support desk serve every institution at once.

## Support desk (`/support`, built 2026-09-08)

The admin side of the messaging core in `acheva-nestjs/src/messaging/`. A
two-pane queue: tickets left, the conversation right — the same shape as both
portals' chat, so an admin who has seen either already knows how to read it.

- **A queue, not a mailbox.** Every admin sees every ticket, including ones
  raised before they joined. The server lists `kind: SUPPORT` by role rather
  than by participation, and adds an admin to a thread the first time they open
  it so their unread count and read receipts start working.
- **Replies go out as "Acheva Support"**, never under a personal name — the
  person answering may change between two messages, and a user should not come
  to expect whoever replied last time.
- **An admin cannot raise a ticket.** The desk answers; it does not write in.
- Files live flat in `features/support/`: `messaging.model.ts`,
  `messaging.service.ts` (SSE via `fetch` + `ReadableStream`, since
  `EventSource` cannot set an `Authorization` header), `message-ticks.ts`,
  `chat-thread.ts` and the page. They are hand-kept copies of the portals'
  versions — the three repos share no package. **Change one, change all three.**
- **The composer's Send is a `type="submit"` button**, and this app imports
  no forms module there — so the form uses `(submit)` with
  `preventDefault()`. It used `(ngSubmit)`, which never fires without
  `FormsModule`/`[formGroup]`: clicking Send reloaded the page and the reply
  was lost (found 2026-11-10; the harness only ever pressed Enter). Any
  `<form (ngSubmit)>` here needs `[formGroup]` or this treatment.
- `/support` is declared `data: { fullBleed: true }`; `Layout` reads that off
  the deepest activated route and turns the shell from a scrolling document
  into a fixed frame, so the two panes scroll on their own.

Verified end to end by `npm run test:messaging-surfaces` in `Acheva-WEB-UI/`,
which raises a ticket in the student portal, answers it here, and checks the
reply reaches the student with no reload.

## Lecturers, Students, Logs (built 2026-11-09)

- `/lecturers` and `/students` share `shared/placement-filter.ts` (School →
  Faculty → Department, each "All" by default) and `shared/pager.ts`. Rows
  open a detail dialog: deactivate/reactivate a lecturer
  (`PATCH /lecturers/toggle-active-status/:id`), correct a student's
  registration number (`PATCH /admins/students/:id/regno`). Students show
  whether their transcript details are complete.
- `/logs` + `/logs/:id` — the ticket log (`src/tickets/` in the backend).
  Status tabs with counts, filters, a form dialog to raise or edit, and a
  detail page with the moves, notes, owner and the trail.
- **Open wide dialogs with `WIDE_DIALOG`** (`core/dialog.ts`). Material caps a
  dialog at 560px and clips anything wider off the LEFT edge with no
  scrollbar; the harness checks for it.
- New UI keeps to brand blue and weight ≤ 500: `adm-chip--brand / --tint /
  --outline / --muted`. **The whole console is at weight ≤ 500 and has no
  green as of 2026-12-08.** Table headers, chips and dialog
  titles are 500, every `fw-600` is now `fw-500`, and `strong`, `b` and `th`
  are capped at 500 in `styles.scss`. `adm-chip--active` is the brand tint.
  Keep it that way: no `fw-600` and no green.
- **Buttons and dropdowns (the user, 2026-12-09).** Every button has a
  border and a 0.875rem, **weight-400** label: `.adm-btn`, the sign-in and
  invite submits, Material's label tokens in `_button.scss`. A text action
  is `.adm-link-btn`, a small outline button (`1px solid #2793ff`, radius
  8 px). **Every dropdown is a `mat-select`** in `mat-form-field
  appearance="outline" class="adm-mat"` inside `.adm-field`, never a native
  `<select>`: `.adm-select` is gone. That covers the placement filter, the
  Lecturers, Students and Logs filters, the ticket form and detail, the
  Management and Department pickers.

## School fees & department options (built 2026-11-09)

- `/department` — an **Options** column; "Add options" / "Manage" opens a
  dialog to add, rename (carried onto every student who chose it) or switch
  off an option. Never delete — students and fees point at them.
- `/school-fees` — Acheva sets each university's fees: school and session
  pickers, the **payout account** card (bank + account number; Paystack
  confirms the holder's name), the **payments** card (in full / 2 / 3 and
  their due dates), and the **fees** grid — one collapsible section per
  department, levels down the side, the department fee plus one column per
  option ("Department fee" placeholder = falls back). "Use the 100 Level fee
  for every blank level" fills a department in one go. Save, then Publish
  (refused until the account is confirmed and a fee is set). Fees that have
  taken payments show tinted and read-only; the number of payments locks
  once any money lands. Amounts typed in naira, sent as kobo via
  `core/naira.ts`.
- **Receipts** (2026-11-10) — below the plan, `receipts-review.ts`: fees
  students paid at the bank or on Remita. Tabs Not yet checked / Verified /
  Rejected / All; open either file (streamed through the API into a new
  tab); Verify, or Reject with a reason the student is shown — a rejected
  receipt stops counting toward their fees. This is the manual check until
  the AI one (reading the Remita QR code) exists.
- **Typing a fee** (2026-11-11): the column is "School Fee Amount" (was
  "Department fee"); the boxes are text inputs that add commas as you type,
  keeping the caret after the digit it followed, and read the amount back in
  words beneath — `core/money-input.ts` (specced). `toKobo` ignores commas, so
  saving is unchanged.
- Covered in browsers by `npm run test:school-fees-ui` in `Acheva-WEB-UI`.

## Invite page & Acheva-only admins (2026-11-11)

- `/register` (`features/auth/register/`) — the invite page, redesigned on the
  sign-in page's split layout (`styleUrls: ['../login/login.scss',
  './register.scss']`). It had been unstyled since the login redesign deleted
  the `login-card` classes it used. The invited address is a read-only card
  (the invite is bound to it); the password rules tick in brand blue as they
  are met (the server's `IsStrongPassword` defaults, lower case included); no
  token → an explanation and a way to sign in.
- **Admins must be on an Acheva domain** — `core/acheva-email.ts` mirrors the
  backend rule. The invite dialog refuses another domain inline; an invite
  link for one (sent before the rule) says so up front and offers no form.
  The server is what holds it.

## Department levels, menu order, the bell (2026-11-11)

- **Create/Edit Department asks for the number of levels** (1–6, required —
  `core/department-levels.ts`); the table has a **Levels** column ("Set
  levels" on older departments). Editing sends the count only when it
  changed, so a rename never trips the server's "students above that level"
  check. The **curriculum page's level buttons and the course dialog's
  level list follow the chosen department** (`levelsFor`); departments
  without a count keep 100–500.
- **Menu order**: Schools → Faculty → Department → Courses (the order they
  are set up in).
- **Courses by option** (compulsory registration, the user, 2026-12-12):
  where a department has active options, the curriculum table gains an
  **Option** column ("Pure Mathematics", or "Everyone") with **Change**,
  which opens `CurriculumOptionDialog` (a multi `mat-select`; none = every
  student). The add-course dialog has the same picker. The engine registers
  a student only for rows that are theirs (`rowsForOption` in the API).
  `core/department-options.ts` (`activeOptions`) is the one source. The
  Registration page's copy now says Acheva registers students when their
  fees clear, and the closing date only governs elective changes.
- **The header bell is real** (`layout/notification-bell.ts`): polls
  `GET /notifications` every minute, unread count in brand blue, a panel
  with mark-one / mark-all read. First use: a Head changing their dues
  total notifies every admin.

## Management — the DVC and Exams & Records (2026-11-13)

`/management` (`features/management/management.ts`): pick a university, then
invite its **DVC** (one per university) and its **head of Exams & Records**
(the head adds the rest of the team from the management portal). Shows the
invite link to copy, everyone with a management account (deactivate /
reactivate — deactivating signs them out at once) and invites not yet
accepted (withdraw). Invite buttons wait for the university to load — a
click before then used to send an invite with no school. Backend
`/management/admin/*`.

## Office holders (2026-12-08)

A Head's, Dean's or DVC's account belongs to the office; the holder changes.
- **Lecturers → a Head's or Dean's row** has an **Office holder** section:
  - Now: the name, or "Awaiting the new holder"
  - Since
  - Before: each former holder with dates and the note

  It has **Record a new holder** (`shared/new-holder-dialog.ts`: what will
  happen, plus an optional note), and the table shows an "Awaiting new
  holder" chip.
- **Management → the DVC card** has the same: the awaiting state, in office
  since, Before, and **Record a new DVC**.
- `holdsOffice` / `holderName` are in `core/people.ts`. The API is
  `recordNewHolder` and `recordNewManagementHolder`. See the backend doc,
  "Office holders and signing names".

## Registration-number rules (2026-12-08)

- **Create / Edit School** (`features/schools/school-dialog.ts`, opened with
  `WIDE_DIALOG`) has a "Registration numbers" section: the admin types ONE
  real number and the rule fills itself in (numbers only / letters, numbers
  and `/ - .`; exactly its length) until they change the rule by hand —
  "Between two lengths" keeps the number in view (11 → at least 10, at most
  11). The example is read back in capitals with ✓ or what is wrong; a summary
  says what students and advisors will be asked for. Editing a school asks
  the API how many existing students do not fit (debounced, nothing saved).
  A saved rule never follows the example.
- `/schools` shows a **Registration numbers** column, a **Set rule** link where
  there is none and a banner counting such schools.
- **Students → Correct registration number** shows the student's school's
  rule under the box and refuses a number that does not fit; opening it
  scrolls the box clear of the sticky actions bar.
- `core/registration-number-format.ts` is a hand-kept copy of the backend's
  rule. **Zoneless gotcha for harnesses**: a dialog's DOM lands a frame before
  its form binds, so typing at once is overwritten by the control's initial
  value — wait for the heading's text first.

## A semester's minimum (2026-12-13)

A semester's minimum can never be below its compulsory units plus the
required electives (the rule is in the root `CLAUDE.md`).
- **Courses page**: the minimum box starts at the required figure. Save
  stays off below it, and a note (`data-testid="block-min-note"`) says what
  the compulsory courses come to. A minimum stored before the rule shows a
  warning.
- **Create Course** (Courses and Dashboard) and the **Option** editor call
  `checkCurriculumEntry` first. `askToRaiseMinimum`
  (`core/curriculum-minimum.ts`) then either confirms the raise, which is
  sent as `raiseMinimumTo` with the row, or explains why the course cannot
  be added (over 24).
- **Import**: refused semesters are listed, with an offer to import again
  with `raiseMinimums=true`. The report lists the minimums it raised.

## Course edit and delete (2026-12-24)

The rules are in the root `CLAUDE.md` ("Course edit and delete").
- **Courses page**: each curriculum row has **Edit** and **Delete**
  (an Actions column; `.adm-link-btn`, Delete with `--danger`, the two
  8 px apart in `.cur-actions` and kept on one line, 2026-12-26). The
  dialogs are `CourseEditDialog` and `CourseDeleteDialog` in
  `features/courses/course-edit-dialogs.ts`, opened `WIDE_DIALOG`; both
  read `GET /courses/:id/edit-info` first.
- **Edit** says the edit applies from now on, naming the department, and
  shows what follows: the results that keep the course as it was, the
  Course Type locked once there is a result, the curriculum rows that
  follow, and the course's last edits (Acheva's signed "Acheva"). A
  minimum that must rise is asked ("Raise to N units and save") and
  resent with `raiseMinimums: true`; Acheva may raise any department's.
  A refusal is scrolled into view; its `scroll-margin-bottom: 112px`
  keeps it clear of the sticky `.adm-dialog__actions`.
- **Delete** confirms a course with no results and takes it off every
  curriculum; one that cannot go says why and offers **Edit instead**.
- `core/course-code.ts` is a hand-kept copy of the API's code rule (the
  staff app has another).
- `npm run test:course-edit-ui` in `Acheva-WEB-UI` drives it (73 checks
  with the Head's side).

## Phones (2026-11-30)

≤ 999 px (`core/services/viewport.ts`) the shell is an app: top bar (page
name, back arrow on a ticket, the bell), tabs Home · Support · Logs ·
Students · More (`layout/more-sheet.ts`: every other page and Sign out).
Every `.adm-table` except the fee grid (`sf-table`, which scrolls sideways)
becomes cards — `adm-aside` sits beside the title, `data-label` labels a
cell, `adm-row-actions` groups a row's buttons. `appPhoneFilters`
(`shared/phone-filters.ts`) folds a filter bar behind a Filters button. The
support desk shows the queue or one ticket, full screen.

Three rules added 2026-12-21, found by the Partners harness, apply to every
page:

- **A card's first line is the title and its aside only** (a
  `tbody tr::after` line break in `styles.scss`). Labelled cells used to
  share that line and squeezed the title to a quarter of the card on
  Schools, Department, Partners and others.
- **A page about one record keeps its heading on a phone**:
  `adm-page-head adm-page-head--record` (a partner, an ID check, a ticket).
  The top bar names only the kind of page ("Partner"); without the class
  the global rule hid the one line saying which.
- **"← All …" links are `adm-back`**, hidden on a phone, where the top
  bar's back arrow does the job (the link was a tap target under 32 px).
  `.adm-check` is 44 px square on a phone.

## Notes

- There is **no `lint` script** in this repo; `ng build` is the gate.
- `ToastService` exposes `success(message)` / `error(message)` only.
- Shared primitives are flat files: `shared/skeleton.ts`, `shared/confirm-dialog.ts`.

## Live updates (the user, 2026-12-29)

Whatever is created, changed or deleted shows at once on the page that is
open, and on the badges and the bell, with no reload.

- `core/live-data.ts` + `core/interceptors/live.interceptor.ts`: every save
  that goes through is announced, and each open page reads its own data
  again. Coming back to the tab does the same, at most every 10 seconds.
- Someone else's change arrives as `data:changed` on the message stream.
  It carries nothing; the open page reads again, after a short random wait.
- A refresh that fails is tried again. If a save made here would stay unseen,
  one message says it was saved and the page needs a reload.
- When the stream is refused with a 401, an ordinary request renews the
  session (or signs out) and the stream connects again.
- **A new page calls `keepFresh(() => this.load(true))` in its constructor.**
  Its quiet load shows no skeleton and no error message, and leaves what is
  on screen when it fails. The newest request wins: cancel the one before.
- **Don't call `load()` after a save.** The announcement does it, and only
  after the server said yes: nothing is guessed on screen.
- **A form being filled in is never written over**: a quiet load leaves a
  dirty form alone, and marks it pristine once what was sent is saved.
- A write that changes nothing a page shows (a check made while typing, a read
  mark) belongs in the interceptor's skip list. A dry run is skipped already.
- Nothing is stored, so sign-out and changing school have nothing to clear.
- It is a hand-kept copy per portal. **Change one, change all.**

## Security: what may be typed, and encrypted bodies (2026-12-13)

The rules are in the root `CLAUDE.md` ("Security hardening").

- `core/security/input-policy.ts` is a hand-kept copy of the API's (and of
  the other four apps', the partner console's included): change one,
  change all six.
  `installInputGuard()` in `main.ts` applies it to every input, textarea
  and contenteditable as you type: a 500 limit (1000 in a textarea), a
  refused character dropped, a one-line hint under the field. The API
  judges by the key it receives (`fieldKind`), so a letter-length field
  must reach it under a long key name (`reason`, `note`, `description`,
  `body`…).
- `core/security/payload.interceptor.ts` (last in `app.config.ts`) seals
  every JSON body to the API with `X-Acheva-Payload: v1` and opens sealed
  answers and errors; `FormData` uploads go as they are. The message
  stream (`features/support/messaging.service.ts`) sends the header and opens each frame with
  `openSseFrame`.
- The key: `ACHEVA_PAYLOAD_KEY` in `.env` (see `.env.example`) and on
  Vercel, the same value as the API's `PAYLOAD_ENCRYPTION_KEY`.
  `scripts/payload-key.mjs` writes it into the git-ignored
  `src/environments/payload-key.ts` before start, build and test; a
  Vercel/CI build without it fails on purpose.

## A code on new devices (2026-12-20)

The rules are in the root `CLAUDE.md`. `core/security/device-sign-in.ts`
is the hand-kept copy; the login page swaps its form for
`features/auth/device-code-step`; signing up from an invite trusts the
browser. The console has no refresh route, so `AuthService.adopt()` keeps
the access token and drops the refresh token. The Devices card is on
`/settings`. Covered by `npm run test:device-code-ui` in `Acheva-WEB-UI`.

## ID checks (2026-12-21)

The IDs the photo check could not confirm at sign-up (the rules are in the
root `CLAUDE.md`, "An ID check at sign-up"). `features/identity-checks/`:

- `/identity-checks`: tabs **Waiting** (with the count) / **Confirmed** /
  **Rejected**, kept in the address (`?status=`). A row is the person, the
  university, the photos sent and why it is here ("Asked for a person to
  check" or after three photos).
- `/identity-checks/:id`: the record (name, number, university, email),
  each photo with what the check found (the kind of document, the names,
  the reasons) and the photo itself, read through the API as a blob
  (`identityCheckImage`; object URLs revoked on leaving). **Confirm it's
  them** asks first; **Reject** needs a reason of 5+ characters, which the
  person reads (`RejectIdentityDialog`). A decided check shows its outcome;
  its photos are gone by then. A 409 (another admin decided first)
  reloads the check.
- **The badge**: `IdentityWaitingService` polls
  `GET /identity/admin/reviews/waiting` every minute and after a decision;
  the sidebar, the phone's More sheet (`badge` on its items) and the
  Waiting tab show it. The bell opens a notice with `meta.type ===
  'identity'` at its check.
- Covered by `npm run test:identity-ui` in `Acheva-WEB-UI`.

## Partners (white-label, 2026-12-21)

Resellers who sell Acheva to universities under their own brand (the rules
are in the root `CLAUDE.md`, "White-label partners"; the API is
`/partners/admin…`). `features/partners/`, menu item **Partners**:

- `/partners`: every partner, with its standing, universities and team;
  search and a standing filter. **New partner** (`partner-create-dialog`)
  takes the business name, the brand name, the slug, the serial prefix,
  the team's email domains, the first owner's email and Acheva's note. The
  partner starts **Setting up**. The owner is emailed an invite good for
  7 days; the link is never shown here, because opening it from their
  inbox is how they prove the address is theirs.
- `/partners/:id` (`partner-detail`, a two-column page; on a phone the
  standing card comes first). The side column has the standing card (**Set
  live**, **Suspend**, **Lift the suspension**), the details
  (`partner-dialogs`) and the brand. **Suspend** (`SuspendPartnerDialog`,
  2026-12-22: "so that the uni won't run on auto pilot") asks for a reason
  the team reads when the console refuses them, and a decision for every
  university the partner holds: **Move to Acheva** or **Export and
  close**. Nothing is chosen for the admin, and the API refuses a
  suspension that leaves one out. The main column has:
  - **Universities** (`partner-universities`): give one of Acheva's, move
    one back (confirmed by name), or **Export and close** one
    (`CloseUniversityDialog`: a reason kept on the Activity page, and the
    university's name typed to confirm). Closing signs everyone there out
    at once.
  - **Closed universities** (`partner-exports`): each university closed
    when it left this partner, and the ZIP of its data. The page asks
    again every 3 s while an export is prepared (15 minutes at most;
    Reload shows where it stands). **Download ZIP** reads it through the
    API, and every download is on the partner's Activity page. A failed
    export can be prepared again, and **Reopen…** opens the university,
    served by Acheva.
  - **What it may offer** (`partner-features`): Acheva's ceiling, "May
    offer" and "Required". Ticking or unticking a feature follows what it
    needs, and a line says so. A note says the apps follow it (enforced
    since 2026-12-22).
  - **Team** (`partner-team`): invite, withdraw, switch off or on, make or
    remove an owner. Acheva may switch off even the last owner (a stolen
    account) and invite a new one.
  - **Addresses** (`partner-domains`): two per app at most, each ticked
    once Acheva has checked its DNS (unticked, it serves nothing). Acheva's
    own addresses and pasted links are refused as you type.
  - **Activity** (`partner-activity`): the partner's trail, newest first,
    with tabs Everything / By the partner / By Acheva. The partner reads
    the same list on its console, so every line names the partner in the
    third person ("Acheva gave Brightpath …"), never "you". A list change
    shows what was **Added** and **Removed** (`listDiff`), features by
    name, and a standing in words.
- `partner-rules.ts` holds hand-kept copies of the API's slug, prefix,
  hostname and feature rules, so a form can say what is wrong before
  sending. The API checks again.
- **Acheva's own partner** reads "Always live", with no standing buttons.
- Covered by `npm run test:partners-admin-ui` in `Acheva-WEB-UI` (199
  checks, desktop and phone). Screenshots go to `screenshots/partners-admin/`.

## Partner billing (white-label §8, 2026-12-22/23)

Acheva's side of the charge per student (the rules are in the root
`CLAUDE.md`, "White-label partners" → Payments; the API in
`acheva-nestjs/CLAUDE.md`, "Partner billing"). `features/partners/billing/`:

- **`/partners`** (`app-partner-settlement-card`): **Acheva's settlement
  account**, the bank account Acheva's share of every partner's charge
  settles to. The bank names the holder as the number is typed, as on the
  school-fees payout dialog (`SettlementAccountDialog`); on save the API
  asks again and sets Acheva's share up afresh on every connected
  partner's Paystack, and a toast says how many. **Count now** counts
  every live partner's students at once, instead of at the next sweep.
- **`/partners/:id`**: the side column's billing summary
  (`app-partner-billing-summary`, four lines and a link). It loads on its
  own, so a slow answer never holds the partner's page back.
- **`/partners/:id/billing`** (`partner-billing.ts`):
  - **Acheva's charge**, which Acheva sets, and **the partner's**, which
    Acheva may step in on (`app-billing-charge-card` and
    `app-billing-period-dialog`: a date range, the amount, a reason, each
    draft checked by the API as you go);
  - **Paystack** (`app-billing-paystack-panel`): the key's hint and mode,
    Acheva's subaccount on it, the guard's last check, **Set up Acheva's
    share again** (repair), **Stop payments…** with a reason the
    partner's owners read (`StopCheckoutsDialog`), and **Resume
    payments**, which the API refuses while the split is still wrong. Only the partner's owners
    connect the key. **Keys on record** (`paystack-keys.ts`,
    `app-billing-paystack-keys`, `data-testid="billing-paystack-keys"`,
    2026-12-24): every key they connected, newest first, with its hint,
    live or test, who connected and replaced it, its state (in use, kept
    until a day, refused by Paystack, deleted), whether it was on the same
    Paystack account as the key before, Acheva's subaccount on its
    account, and what it took (paid, waiting, not confirmed). A relative
    of the console's `paystack-keys.ts`, in the third person;
  - **Students counted** (`app-billing-counts-panel`): per university and
    session, paid and unpaid, what is owed to Acheva, the names, and
    **Count now** (a partner that is not live is not counted);
  - **Dues and school fees** (`app-billing-payouts-panel`,
    `payouts-panel.ts`, 2026-12-24): whether the partner's universities'
    dues and school fees go through its Paystack ("On their Paystack") or
    Acheva's, and why; when stopped, since when and why (`billing-payouts-
    stopped`). Each payout account, by university (school fees first):
    its state, the holder, bank and last four digits, the subaccount code
    on their Paystack and when it was made, and the problem, the last
    error or when it was checked. Once the partner has connected
    Paystack: **Check now** (asks Paystack about every subaccount; a
    change stops them), **Stop on their Paystack…** (`StopCheckoutsDialog`
    with `payouts: true`: its own title, text and button; the reason is
    stored as "Acheva stopped them: …" and the owners read it) and
    **Resume on their Paystack** (puts each subaccount back; the API
    refuses while one is still wrong, and the panel shows its sentence);
  - **Payments** (`app-billing-payments-panel`): what was paid into the
    partner's Paystack, one kind at a time, as tabs (**Service charge**,
    **Departmental dues**, **School fees**; `billing-payments-kind-*`),
    with Paystack's reference, the shares (for dues and school fees, what
    reached the department or the university, and the split check's
    note), a date range and the other filters, and Download CSV under the
    API's name for the kind. Once the partner has more than one key on
    record: a **Paystack key** filter (`billing-payments-key`, a
    `mat-select`: every key, each key, or payments from before keys were
    recorded) and column, and a pending payment no key can confirm shows
    its "Not confirmed: …" note (`billing-payment-unconfirmed`). The CSVs
    end with "Paystack key" and "Note".
- **The bell**: a notice with `meta.type === 'partner-billing'` (the
  partner connected Paystack or changed its charge, payments stopped,
  dues and school fees stopped on its Paystack) opens that partner's
  Billing page.
- **Hand-kept copies with the partner console** (`acheva-partner-WEB-UI`):
  `billing.model.ts` (this copy adds Acheva's settlement account at the
  end; both carry the key types), `paystack-keys.ts` (a relative: the
  same facts in the third person), the charge card, the period dialog,
  `core/day-first-date.ts`
  (pickers read and written DD/MM/YYYY whatever the locale) and
  `public/styles/components/_datepicker.scss`. Change one, change both.
- **Phones**: a panel's buttons stack, and its tables (`adm-table`) are
  cards.
- Covered by `npm run test:partner-billing-admin-ui` in `Acheva-WEB-UI`
  (245 checks, desktop and phone; since 2026-12-24 also the Dues and
  school fees panel against the Paystack stand-in, the Payments tabs,
  and the partner's key replaced with one on another Paystack account:
  Keys on record, a late payment confirmed through the kept key, the
  key filter and column, the CSV and the Activity line).

## Invoices (white-label §8, monthly, 2026-12-23)

Acheva's monthly invoices to partners (the rules are in the root
`CLAUDE.md`, "White-label partners" → Invoices; the API in
`acheva-nestjs/CLAUDE.md`, "Partner invoices"). `features/invoices/`,
menu item **Invoices**:

- **`/invoices`** (`invoices.ts`), the desk:
  - tiles: what is outstanding, what is overdue, and the partners'
    messages to answer, each with **Show**;
  - tabs by status, a partner filter and "Only those with a message to
    answer", all kept in the address (`?status=`, `?partner=`,
    `?notices=open`, `?page=`), so the Billing page links to it filtered;
  - **Acheva's details** (`InvoiceSettingsDialog`): the name, address, RC
    number, TIN, accounts email and phone, days to pay (1–90), VAT (0–25%)
    and a footer line, each checked as typed. Until they are saved, the
    desk says invoices carry only "Acheva", 14 days and no VAT;
  - **Issue now** (`IssueNowDialog`): a month that has ended (the last
    12), for the partner the desk is filtered to or every partner. The
    answer lists what was issued and what was not, and why.
- **`/invoices/:id`** (`invoice-detail.ts`): who it is from and who it is
  made out to, the lines, the totals and the balance, the payments, the
  messages and the trail, and the PDF and CSV (read through the API). The
  side column says what to collect and holds the actions
  (`invoice-dialogs.ts`):
  - **Record a payment** (`RecordPaymentDialog`): the method (bank
    transfer, tax withheld with the credit note's number, waived with a
    note, other), the amount (`appMoneyInput`), the day (never after
    today) and the reference;
  - **Cancel** a payment, with a reason (`InvoiceReasonDialog`);
  - **Confirm** a partner's "we paid" (`ConfirmNoticeDialog`), or
    **Decline** it with a reason the owners read;
  - **Send a reminder** on an overdue invoice (not within 20 hours of
    the last);
  - **Void**: only the partner's latest invoice, with no payment standing
    on it ("To void it, cancel its payment first."), with a reason.
- **Paid online** (2026-12-23/24; the partner's owners pay on Acheva's
  own Paystack from their invoice's page, white-label §8, "Paying an
  invoice online"):
  - the side column says whether they can (`onlineState`: "…can pay it
    online, on Acheva's Paystack", up to a figure while a "we paid"
    message waits on Acheva, or why not, e.g. no Paystack key for
    Acheva's own account);
  - a checkout still open is named ("Brightpath started paying ₦… online
    on …"), and the invoice cannot be voided until it finishes or lapses,
    15 minutes after it opened (the API refuses it too);
  - an online payment is listed as **Paid online** with Paystack's
    reference. Acheva never records one by hand: `RecordPaymentDialog`
    offers no such method (`ManualPaymentMethod`), and the API refuses
    it. **Cancelling one** warns first that the money is in Acheva's
    Paystack and must be refunded from Paystack's dashboard before the
    payment is cancelled.
- **The Billing page's panel** (`features/partners/billing/invoices-panel.ts`):
  the partner's invoices and totals, **Issue now** for that partner, a
  link to the desk filtered to it, and **who its invoices are made out
  to**, which Acheva may change (`BillToDialog`; the partner's owners are
  told).
- **The badge** (`InvoicesWaitingService`: `GET
  /partner-billing/admin/invoices/waiting` every minute, and after each
  action) counts messages to answer plus overdue invoices. It shows on the
  side bar (its `aria-label` reads "Invoices, 1 message to answer, 1
  overdue") and in the phone's More sheet.
  - **The More sheet reads its badges live** (`IMoreSheetData.items` is a
    signal, since 2026-12-23). It used to take a snapshot when it opened,
    so a count that landed a moment later never showed (the ID checks'
    badge had the same fault).
- **The bell**: a notice with `meta.type === 'partner-invoice'` opens the
  invoice.
- **Hand-kept copies with the partner console**:
  `core/models/invoice.model.ts` (this copy adds Acheva's side at the end)
  and `core/invoice-format.ts`. The `BillToDialog` here is a relative of
  the console's. Change one, change both.
- **Phones**: the tables are cards; an invoice's number, and the partner's
  name on an invoice's page, are 44 px targets.
- Covered by `npm run test:partner-invoices-ui` in `Acheva-WEB-UI` (229
  checks with the partner console, desktop and phone), and paying online
  by `npm run test:invoice-online-ui` (111, both consoles, against a
  Paystack stand-in; run each alone).
