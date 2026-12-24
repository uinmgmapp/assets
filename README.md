# Assets platform

One asset register for the company, split into groups that each belong to a team:
IT assets to the IT team, building and facility assets to the GA team. Each team
sees and manages only its own group. Portal admins see all groups.

Served at https://uinmgmapp.github.io/assets/ (GitHub Pages, same site as the portal,
so the portal sign-in carries over). Data lives in the core Supabase project
(uinmgm-core); migrations are in `supabase/migrations`.

- **Register:** shared fields (code, type, site, unit, responsible, holder, status) plus each group's own fields.
- **QR labels:** point to the field app (`/field/#asset=CODE`), so anyone can report a fault from a label.
  People outside the group see only the code, name and site.
- **Handovers:** a manager hands an asset to a person; it is theirs once they accept under My assets.
- **Counts:** a manager starts a count for a site (or all); the team marks each asset found or missing; closing needs two-step sign-in.
- **Teams and fields (admins):** who is in each group (manager or staff), and each group's extra fields and types.

Writes go only through database functions that check the caller's group and role.
The publishable key in `src/shared/config.ts` is safe in a public site. Never put a secret or service_role key in this repository.

`src/shared` is copied from the portal repository (`packages/shared`); keep the two in step.
