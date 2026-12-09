# QR Table pilot specification

## Product and flows

QR Table runs the dine-in checkout and kitchen workflow for one independent Lahore venue. Guests scan a printed table link, join the currently open session, browse a shared English or Urdu menu, add items and view the bill. Staff open and manage the check, take orders from the same menu, and record cash or an approved external terminal payment. The kitchen sees station-specific tickets. The manager closes the shift against counted cash.

| Surface | Main flows |
| --- | --- |
| Floor and POS | Open, select, move or merge a table. Enter an order, discount, record payment, print receipt, close check. |
| Guest | Confirm branch and table, join with optional code, browse, add to order, view bill, pay at counter or try demo payment. |
| Kitchen | Filter station, prepare, mark ready and serve, print ticket. |
| Manager | Configure tables, menu and service settings. Review shift, refunds and reconciliation. |
| Platform | Read onboarding and connector status. Scope and audit support access. |

## Data and invariants

An organization owns branches. A membership gives a staff user permission on one branch. A branch owns tables, stations, menu items, tax profiles and shifts. A check is the active table session. Guest grants expire and authorize exactly one check. Orders and line snapshots reference the check. One ticket per order and station routes each line once. Money is integer paisa. Price and rate snapshots survive menu changes. The pilot rounds tax half up to the nearest paisa. Payments, refunds and fiscal documents remain distinct. Authoritative balances and mutations are transactional. Shift events use the Asia/Karachi reporting timezone.

## API contracts

JSON requests use same-origin staff session cookies or a guest grant bound to one check. Mutations that can be retried take a client request key. Conflicts return 409 and require refreshing the check. Unauthorized or expired access returns 401 or 403. Unknown or out-of-scope records return 404.

| Route | Contract |
| --- | --- |
| POST /api/session | Authenticate staff. Returns role and branch. |
| GET /api/state | Role-scoped branch data for staff. |
| GET /api/guest/:token | Table identity, menu and current grant state. |
| POST /api/guest/:token/join | Validate current check and optional code, issue short-lived grant. |
| POST /api/action | Staff mutations for tables, orders, tickets, payments, menu and shift. |
| POST /api/guest/:token/action | Add an order, reserve a demo payment or retrieve the scoped bill. |
| GET /api/events | Branch-scoped change signal. Clients refresh authoritative state. |

## Milestones

1. Run a complete counter payment and shift close locally with seeded roles, kitchen display, bilingual guest surface and print views.
2. Validate branch hardware and fiscal requirements. Integrate one approved fiscal vendor and one regulated merchant payment provider after written approval. Verify real callbacks, refunds, settlements, mixed-tender tax and incident recovery.
3. Extend branch management, stock, purchasing and accounting exports. Prioritize other channels and native devices after observing pilot demand.

Workflow references only. [qlub](https://qlub.io/sa/en/pay-at-table) · [Clover kitchen display](https://www.clover.com/kitchen-display-system) · [Square menus and channels](https://squareup.com/help/us/en/article/8553-manage-your-menus-across-locations-and-sales-channels)
