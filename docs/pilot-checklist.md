# One-branch pilot hardware and checks

| Equipment | Acceptance check | Status |
| --- | --- | --- |
| Printed table QR | Scan each code and compare displayed venue and table. Reuse after close to confirm prior-party data stays private. | Browser QR view checked. Physical scan pending. |
| One Android tablet and one desktop browser | Run guest and staff ordering, button ergonomics, shifts, and reconnect with pending orders. | Desktop browser demo checked. Target Android and desktop OS pair pending. |
| iPhone and Android guest phones | Scan at the table, join with a code, switch Urdu, order, and view the receipt. Check low light and weak connectivity. | Device test pending. |
| Kitchen or bar tablet or small computer | See the target station’s ticket once, advance preparation, and print or reprint a paper ticket. | Station routing verified in browser and automated tests. Device test pending. |
| One thermal receipt printer | Pair through OS/browser, print at actual paper width, check totals and line wrapping, then unplug and test recovery. | Browser print layout implemented. Physical pairing and output pending. |
| Branch LAN router and server | Disconnect WAN, then disconnect one device, restart browser and server, and verify no duplicate queued order. | Request replay verified across database restart. Full venue outage rehearsal pending. |
| Existing bank terminal | Record the approved terminal reference and reconcile the POS record with the actual terminal batch. | Staff-recorded payment path implemented. Actual terminal and bank batch pending. |

The accountant and authorized fiscal provider must agree on the pilot venue's invoice and refund process, relevant authority, payment-method tax rules and outage handling. The selected acquirer must confirm live merchant onboarding, same-phone support, signed events, expiry guarantees, refunds and settlement files. Run the full pilot on the named devices with real credentials only once approvals and credentials are available.

## Software rehearsal

The browser rehearsal opened Table 01 through its table link, sent an iced-drink order with the no-ice modifier, and advanced the beverage ticket. Staff added bread to the same check and recorded PKR 615.60 as demo cash. The printed-receipt view showed the matching value, the sale appeared in the shift report, and the guest link stopped showing the bill once staff closed the check. The automated suite exercised shift close against counted cash, partial refunds, equal shares, expired and duplicate payment events, role and branch isolation, and queued request replay after database restart.
