# QR Table

QR Table is a runnable, one-branch restaurant POS prototype for Lahore. The local demo uses Saffron House and shows the complete guest order, kitchen ticket, counter payment, printed or digital receipt, and shift-close flow.

## Run locally

Requires Node.js 24 or later. The demo stores data in `data/qr-table.sqlite`.

```sh
npm ci
npm start
```

Open [http://127.0.0.1:4545/pos](http://127.0.0.1:4545/pos). The local demo opens as the manager. Use the account menu to switch to server, cashier, or kitchen. The seeded usernames are `manager`, `server`, `cashier`, and `kitchen`, all with password `table24`. Keep these demo accounts on a private test network.

## Try the workflow

1. Open a free table. In its check options choose **Table QR**, then open the guest page in a separate tab or print the code. To test from a phone, use the reachable guest website origin in the QR dialog.
2. On the guest page, choose **Join table**. Add a dish and a drink, then send the order. Switch to Urdu to check the RTL menu.
3. Add another item from the staff check. In **Kitchen display**, verify the hot and beverage tickets, advance their status, and print a ticket from the browser.
4. On the staff check select **Take payment**. Record demo cash or a confirmed external-terminal payment. When the balance is zero, choose **Close check** and print the receipt.
5. Open **Reports** to see the sale, method totals, expected cash, and the closed check. Close the remaining seeded open checks to exercise shift close. For demo digital payment, use the guest bill's **Try demo payment** option.

## Implementation

- A modular Node.js and TypeScript server uses SQLite transactions and WAL. SQLite is the rollout choice for one branch using one local server. A shared database such as PostgreSQL is the next step before running multiple application instances.
- The browser client uses native modules, a small CSS layer and server-sent events. Guest visits work without installation. An installable staff shell caches static assets. Branch reads, guest bills and payment data use server authorization.
- Cash and confirmed terminal payments are staff-recorded. The digital adapter simulates checkout, callbacks, expiry and refunds. The fiscal adapter creates a demo preview record. A browser receipt identifies itself as a payment record.
- While an already authenticated device loses its server connection, staff can queue items on an existing check. Queued items persist in the browser and replay with the same request key after reconnecting. Staff must resolve orders flagged for review. Collect and record cash when connected to the local branch server. Offline cashier tender entry and isolated kitchen delivery require separate validation and are outside this implementation.
- The branch settings support table codes, printable order QRs, menu editing, tax profile examples, stations and device records. The Platform screen shows branch-local diagnostics and audit events. The provisioning command is the operator entry point for new branches and staff accounts.

## Handoff

- [Product specification and API contracts](docs/product-spec.md)
- [Private staging deployment, backups and recovery](docs/deployment.md)
- [Pilot hardware and verification checklist](docs/pilot-checklist.md)
- Run the domain regression suite with `npm test`.

See [Restaurant workflows and launch checks](docs/modules.md) for the expanded back office, mobile and role-specific entry points.
