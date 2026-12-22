# Phase 9.1: Staff panel by department

Built 2026-11-26. The Payload admin becomes a plain, light panel for people who only edit text.

## What a department account sees

- **Home screen** (`src/components/admin/panel/PanelDashboard.tsx`): a "Găsește pagina" box, the three steps (find, edit, save or publish), and one card per section of the account's department with its last changed documents and their status.
- **Finder** (`GET /api/panel/find?q=`, `src/lib/panel/find.ts`): a pasted site link (`https://agrinvest.ro/en/...`, `/magazin/...`) is matched by page path or by the last URL segment as a slug; anything else is a title search. Only the account's own sections, with its own access rules. English links open the English version.
- **Navigation**: only the department's sections (`admin.hidden`). Light theme only, brand logo, plainer Romanian on the save buttons ("Salvează ciorna", "Publică pe site", "Retrage de pe site").
- **Edit screens**: text and status. Slug, parent page, home flag and page languages are read-only outside the admin, so a text edit never moves a live URL. The API tab, column picker and bulk selection are hidden for department accounts (`PanelMode` sets `html[data-panel]`).

## Departments (`src/access/departments.ts`, the single source)

Rebuilt 2026-11-27 on Agrinvest's organisation chart. Each department has its own prices and its own requests; there is no separate prices or sales department.

| Role        | Name                  | Sections                                                                                                                                   |
| ----------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `cereale`   | Cereale               | grain leads, its page (`/cereale`), the five grain crops, media                                                                            |
| `silozuri`  | Silozuri              | bases (capacity, drying capacity, rail siding, contact), its pages (`/depozitare`, `/depozitare/uscare`), media                            |
| `comercial` | Comercial (magazin)   | orders, input leads, products (prices are on the variants), categories, brands, active ingredients, documents, shop home, its pages, media |
| `ifn`       | Financiar (IFN)       | credit applications, finance leads, finance products (and their rates), finance questions, finance guides, its pages, media                |
| `logistica` | Logistică             | transport leads, its pages, media                                                                                                          |
| `motorina`  | Motorină              | diesel price, diesel leads, media                                                                                                          |
| `continut`  | Conținut              | its pages, articles, news and market notes, people, social posts, media                                                                    |
| `admin`     | Administrator general | everything, plus the technical sections (news, outbox, menus, figures, accounts, jobs) and pages with no department                        |

**Shared sections are split by document** (`rowRules`): a department lists, finds and edits only its own pages, guides and leads (`admin.baseListFilter` plus a query from `editors`). Leads are also read-protected per type.

- **Pages** carry a `department` field (sidebar, admin only). The grain page belongs to Cereale, storage and drying to Silozuri, shop terms, returns and complaints to Comercial, `/finantare` to Financiar, logistics and delivery to Logistică, and the home and company pages to Conținut. The privacy and cookie pages have none, so only the admin edits them. A new page gets the department of its Romanian path's first segment (`defaultDepartment` in `Pages.ts`).
- **Guides** by section: `finantare` and `pagina-finantare` belong to Financiar, `ghid`, `stiri` and `piata` to Conținut. The section field is admin only.
- **Leads** by type: `vanzare-cereale` and `depozitare` go to Cereale, `inputuri`, `general` and `quick` to Comercial, `finantare` to Financiar, `logistica` to Logistică and `motorina` to Motorină. `parteneri` and `cariere` stay with the admin. The type field is admin only.

Departments update and change status; only the admin creates and deletes, except new diesel price rows (Motorină) and media uploads. Grain buy prices have no department since 2026-12-11 (Agrinvest quotes no prices for now): the admin only. An account without a role sees no section. Credit applications stay IFN-only (an admin needs the `ifn` role too).

## Accounts

Department accounts sign in with a **username**, not an email (`auth.loginWithUsername`, email optional; personal accounts still sign in with their email). `npm run apply:panel` (deploy step) adds the eight accounts from `data/panel/accounts.json` (`admin`, `cereale`, `silozuri`, `comercial`, `financiar`, `logistica`, `motorina`, `continut`) when they do not exist; it never changes an existing account. It also removes the first sample accounts (`panou.*@agrinvest.ro`). The file holds Payload PBKDF2 hashes (600 000 rounds) of long random passwords, never the passwords; those went to the owner. To rotate one, change it in the panel (Conturi) as admin.

Migration `20261126_220937_panel_org_chart` maps the old roles (`magazin` becomes `comercial`; `preturi` and `vanzari` are dropped), adds `users.username` and `pages.department`, and sets each existing page's department by path. Rehearsed on a copy of the local database: migrate and `apply:panel` twice, then each account signed in and listed only its own pages.

## Checks

`tests/int/panel.int.spec.ts` (department access, per-document split of pages, guides and leads, username accounts, self-only accounts, link parsing); `tests/e2e/admin.e2e.spec.ts` (admin still sees everything). Migration `20261126_212358_panel_departments` added the first roles and the account name.

## Edit this page (9.2)

Built 2026-11-26. A staff account signed in to the panel sees an **"Editează pagina"** button (bottom right) on the public site, on every page its department may change; it opens that document's edit screen directly (English pages open the English version).

- **Which document**: `src/lib/panel/onPage.ts` maps a public path to what it shows, following `src/i18n/routes.ts`: CMS pages by path, shop categories, products, brands and active ingredients by slug, the shop home global, finance products, questions, guides and fixed finance pages, farmer guides, news and market notes (Guides by section and slug), authors and crops. Price pages and diesel link to their price lists ("Editează: prețuri de achiziție").
- **Who sees it**: `GET /api/panel/here?path=` (`src/lib/panel/here.ts`) answers staff only, with the same department rules as the panel; pages a department does not own show no button.
- **Visitors pay nothing**: the panel cookie is httpOnly, so the proxy keeps a readable `ag-staff=1` flag in step with it. Without the flag the page never calls the endpoint and never loads the bar's code. The flag grants nothing; the endpoint checks the real session.
- Pieces: `src/components/staff/StaffEdit.tsx` (loader in the locale layout), `design-system/patterns/StaffEditBar.tsx` (with story). Tests in `tests/int/panel.int.spec.ts`.
- **Sign-in from the site**: the footer's last bottom link, "Autentificare echipă" / "Staff sign-in", goes to `/next/staff`, which opens `/admin/login?redirect=<the page>`; after signing in the person is back on that page with the edit button. A plain, `nofollow` link (`plain` in `SiteFooter`'s `bottomLinks`), no client code.

## Sidebar, login and video guides (9.4)

Built 2026-11-27.

- **Sidebar** (`src/components/admin/panel/PanelNav.tsx`, categories in `src/lib/panel/nav.ts`): Acasă and the guide on top, then each department's sections in work categories with icons; the admin also gets every other section folded under "Tehnic". Payload's own link list is hidden. The sidebar opens by itself on screens from 1024 px (Payload closed it below 1440 px).
- **Login** (`LoginParts.tsx`): the brand panel over the grain photo on the left, a heading and a help line around the form. Payload's "forgot password" link is hidden: department accounts sign in with a username and have no mailbox; the administrator resets passwords.
- **Video guide per department** on the panel home (`PanelGuide.tsx`, `GuideVideo.tsx`): one Romanian video for each department (`public/panel/ghid-<role>.mp4`, about a minute each) showing how to reach its sections, edit, save and publish, with chapters that jump in the video. The admin sees all six as tabs. The written guide (infographic, steps, tips, questions) is folded under it.
- **Recording** (`scripts/panel/record-guide.mjs`): drives the local panel as each department account, draws the captions and the cursor, and puts back every value it changed. Re-record after changing a department's sections: `PANEL_ACCOUNTS=<local passwords file> node scripts/panel/record-guide.mjs [role …]`; it rewrites `src/lib/panel/guide-videos.json` (chapters).

## Activity log (9.5)

The admin sees who signed in and who changed what: **Administrare → Jurnal activitate** in the sidebar (`/admin/jurnal`, `src/components/admin/panel/AuditView.tsx`). Department accounts cannot open it.

- **What is recorded** (`src/lib/audit/record.ts`, collection `audit-log`): sign-ins, sign-outs and failed sign-ins (the name typed, never the password, with IP and device); every create, change, publish, unpublish and delete made by a staff account in any collection or site setting, with the changed fields and their text before and after (`src/lib/audit/diff.ts`; blocks and rich text are compared inside, lists only say they changed, account secrets never appear). A save with nothing changed writes no row. Work without a staff account (visitors' forms, the news job, deploy scripts) is not logged; a save can opt out with `context: { skipAudit: true }`.
- **Rows are permanent:** only the admin reads them, and nobody can edit or delete them through Payload. A row is written in the save's own transaction, and a failed log write never fails the save.
- **The screen:** one line per account (last sign-in, sign-ins and changes in 30 days, click to filter), failed sign-ins in the same period, then three tabs: Modificări, Autentificări, Înainte de jurnal.
- **Before the log** (`src/lib/audit/history.ts`): rebuilt from what the database still holds, never written anywhere: saved versions (each compared with the version before it), the created and changed times of the other staff sections and the site settings, and the sign-ins Payload still keeps per account (it drops expired ones at the next sign-in, so this is the latest ones, not all). Nobody recorded the author then, so these rows say "autor neînregistrat". Five or more documents of one section saved within 30 seconds of each other are folded into one "Import" row (a deploy or an import).
- **Deploy:** one additive migration (`20261202_145601_audit_log`: a new table and indexes), applied by the Vercel build as usual.

## Client edits of 2026-12-11 (Head of Grain Trading)

- **Buy prices** leave the Cereale panel: Agrinvest quotes no prices and connects to no exchange for now. The section stays for the admin; the site already hides own prices (`showOwnPrices = false`), and the edit button on crop and price pages no longer points to it.
- **Grain leads** (`vanzare-cereale`, `depozitare`) are routed to Cristina Sipos (+40 786 335 647, phone not published); the requests received until then (test and demo) were removed.
- **Silozuri** is a new department (username `silozuri`, password handed to the owner): it owns the bases and the Storage and Drying pages. Bases gain `dryingCapacity` (t/24 h) and `rail` (a rail siding); the map's county box shows them when filled. The Valea Nucarilor base was removed, and register figure S1 went from 17 to 16 bases.
- **Crops** have a `harvestOrder` (1 orz … 5 porumb), the collection's default sort, so every crop picker and list follows the order of the site. Cereale lists only the five grain crops; the shop's other crops are the admin's.
- **Quality parameters** (her "Parametrii de calitate a produselor", received the same day) live in `src/lib/grain-quality.ts`. Each crop's `quality` group keeps base moisture and base foreign matter (also the net price calculator's bases) and the minimum hectolitre mass (the calculator's minimum). A `parameters` list holds the rest, each with a base and a limit, for example protein 12 % with min. 11.5 % for bread-making. Crop pages show it all as a table (`#calitate`, `FactTable`). The demo limits are gone.
- **Cristina Sipos**: Coordonator Dep. Achiziții Cereale, sipos.cristina@agrinvest.ro (from the same file).
- **Panel forms in Romanian:** Bases, Leads, Crops and the shared FAQ and SEO fields have ro/en labels. Leads show "Produse" only for shop requests. On Crops, only the admin changes the technical key and "Agrinvest buys this crop". Bases are listed by name, with drying and rail columns.
- **Deploy:** three migrations: `20261211_115142_silos_department` (enum values and columns), `20261211_121120_crop_quality` (the parameters table) and `20261211_121121_client_data` (all the data above, after the schema: a new enum value can't be used in the transaction that adds it). Rehearsed twice on a database built from the code on `main` (migrate, seed, seed:demo, apply:panel), then migrate and apply:panel run twice. The crops list cache is now keyed by the deploy's commit, like the bases, so the new values reach the pages.
- **Videos:** Cereale (requests, the five crops, quality parameters, the grain page) and Silozuri (a base's drying and rail siding, location, publishing, its pages) were recorded on 2026-12-11 in `scripts/panel/record-guide.mjs`. Since the panel reopens the last tab used, a scenario selects its tab first.

## Simpler edit forms (9.6)

Built 2026-12-22. The finance edit screens show a department the texts it writes and the review it signs, not the plumbing. This changes the form and its styles only, never access: hidden values stay in the document and are saved back unchanged. The admin, deploy scripts and tests see every field as before.

- **One helper** (`src/fields/staff.ts`): `adminForm(field)` wraps a field in a row that department accounts do not get. Never put `admin.condition` on a field that holds a value: Payload then drops the column's NOT NULL (a migration) and makes the generated type optional. A row, a `tabs` field or an unnamed tab leaves both as they were.
- **The slug stays visible**, labelled „Ultima parte a adresei (link)” with the sentence that only the administrator changes it. Payload's slug component renders no description, so the sentence sits on an unnamed group (heading „Link”) around the field: no column, no data change. Payload skips the validation of a hidden field, and that validation is what stops a department's "restore version" from saving without the Romanian address. Do not hide it until restore keeps the address (below).
- **Finance:** the key, the SEO texts, order, topic, placement and linked-document fields, the calendar and tools switches, the contact person (not shown on the site) and, outside finance products, the state of the figures (only a product page reads it).
- **Also:** Pages hide their SEO tab, department, home flag, parent and languages; the finance hub page shows only its title and summary (its blocks and FAQ are not rendered). Bases hide the SEO tab; Crops the key and SEO; applications and requests the campaign tags; finance requests the empty base and crop.
- **Borrower types and guarantees** on finance products show only while they hold something, so staff can still correct what is public. The documents list is always hidden (the page does not show it). Application steps stay visible.
- **Kept for staff:** sources (shown on the page; a new public fact needs one) and the review stage, date and name (the launch check needs `legal-approved`).
- **A required value that is missing stays visible** (question topic and credit): Payload does not check a hidden field, so hiding them empty would let a department publish an unfinished question.
- **Lists:** no slug, parent, department or editorial-brief columns in the finance lists and Pages; the admin can add them back with the column picker. Guides lose Pillar and Brief status by default for Conținut and the admin too.
- **Editors are told** that `{{…}}` codes are filled in by the site, and that borrower types and guarantees show on the credit page.
- **Left as before:** SEO on shop products and hubs, and on Conținut's guides, news and market notes.
- **SEO texts are now the admin's to keep current.** A page with its own SEO title or description keeps showing it in search results after a department changes the visible text.
- **Two buttons are hidden from department accounts by style only** (`custom.scss`, `html[data-panel='simple']`): „Renunță la modificări” with the dash before it, and the slug's unlock and generate buttons. Payload's slug component ignores field access, so it offered departments a change the server drops. This is not access control: what the server accepts is unchanged.
- **The guide** no longer recommends restoring or reverting: correct a draft and save again; open „Versiuni” to see an older text and ask the administrator to restore it.
- **No migration.** `generate:types` changes comments only; no import map change.

### Open: departments have no safe way back (Payload 3.92.1, not changed here)

- **„Versiuni”: a department can open and read a version, but restoring it** („Readu această versiune” or „Readu ca ciornă”) is refused with a "Slug" field error: field access removes the admin-only slug from the restored data. The buttons still show. For the admin it works, in both languages.
- **„Renunță la modificări”** (the admin still has it) reads the published document in one language and saves it back. Saving starts from the newest draft, so the other language's draft text goes public.
- **The published version is pruned** after `maxPerDoc` draft saves (20, pages 50).
- **The recorded videos** in `public/panel/` still show the older forms.

## Drafts and preview

- **"Ciorne"** (menu, a block on the first page and `/admin/ciorne`): documents whose newest version is an unpublished draft, in every collection with drafts, limited to what the account may edit (`update` access, `src/lib/panel/access.ts`; reading is wider). Two groups: changes to documents that have a public version, then never published or taken off. Code: `src/lib/panel/drafts.ts`.
- **Who saved**: the admin sees the name from the activity log. A department sees only "dumneavoastră", "alt cont" or "necunoscut": `ownSave` is the one read of the log made for them, and it returns no name. Only an entry written after the newest version counts, so a save with no log entry (a script, or nothing changed) is "necunoscut".
- **"Previzualizare"**: pages, finance products, finance questions, finance guides and the page about the IFN. It shows the last saved version; on the edit screen the button first saves unsaved changes as a draft. `/next/preview?collection&id&locale` computes the address on the server. Every render checks draft mode, a live staff session and the right to edit that document (`src/lib/preview/draft.ts`); otherwise the published page or a 404 is shown. Drafts never pass through `unstable_cache`.
- **Not covered**: articles, news and market notes, the simulator and application texts, shop products, categories, brands, active ingredients, crops and bases. Lists, breadcrumbs of other pages, related links and menus on a previewed page show published content.
