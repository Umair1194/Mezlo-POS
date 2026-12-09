# Private staging deployment

Deploy a single Node.js 24 process on a branch computer or private host with a persistent local volume. Keep the service behind HTTPS for device testing. Set `QR_ORIGIN` to the exact website origin used by browsers and by printed table QRs. Forward the usual Host and Origin headers, and disable buffering for `/api/events` in the reverse proxy. Server-sent events use a 20-second heartbeat.

The Dockerfile starts with demo sessions disabled and volume path `/app/data`. To create a private staging workspace, mount a new directory writable by the container user, then provision it. Demo seed databases can only run in demo mode.

```sh
docker build -t qr-table .
docker volume create qr-table-staging
docker run --rm -v qr-table-staging:/app/data qr-table \
  node src/provision.ts branch pilot "Pilot Restaurant" lahore "Lahore Branch"
docker run --rm -i -v qr-table-staging:/app/data qr-table \
  node src/provision.ts staff lahore manager pilot-manager "Pilot Manager"
docker run --rm -p 127.0.0.1:4545:4545 -e QR_ORIGIN=https://pos.example.test \
  -v qr-table-staging:/app/data qr-table
```

For the staff command, supply a private password of at least 12 characters through standard input, then signal end of input. Use unique credentials per person. For a host process, use the same commands with Node, `QR_DEMO=0`, and an explicit `QR_DB` path. Configure the HTTPS proxy and DNS before using the placeholder origin. Run `GET /api/health` for liveness and monitor service errors and branch sync exceptions.

## Device network and recovery

For a private demo with multiple devices, start the server with `HOST=0.0.0.0` on the branch LAN and choose the server’s reachable LAN address for generated QRs. Use HTTPS for PWA installation on physical devices. A local server and LAN preserve POS and kitchen operation through an upstream internet outage. A separate tablet-to-server outage queues only staff orders for already-open checks. Staff can still see which queued orders need review after reconnecting. Guest ordering depends on reaching the server. Digital confirmation depends on the selected provider once it is integrated.

Back up using SQLite's online backup facility or stop the service and copy the database together with any WAL sidecars. Use an encrypted backup location and rehearse restoring to a separate directory. Start the restored service on a private port and compare the last closed shift, payment totals and pending queue behaviour before switching a branch. A restarted service automatically runs unapplied migrations on the persistent volume.

This deployment is for private testing. Production requires branch-specific fiscal approval and an authorized adapter, partner terms for digital payments, managed access and recovery, operational monitoring, and a venue rehearsal.

## Hosted Vercel demo

Use a dedicated Vercel project, a private Vercel Blob store and Node.js 24. Connect the store to the project’s production environment so Vercel provides `BLOB_READ_WRITE_TOKEN` or the supported Blob OIDC binding. Then run `vercel deploy --prod`. Keep the store credential in Vercel environment settings.

The hosted demo stores a fresh seeded SQLite file in private Blob storage. Each request uses its own temporary copy. A successful mutation uses the last read ETag to conditionally save the snapshot before confirming success to the browser. Concurrent writes never silently replace newer data. The browser can retry a conflicted save using the same request key. The hosted version polls for changes. The local version continues to use server-sent events. The hosted route reports 503 if durable storage is unavailable.

The public demo roles share this synthetic dataset. Use sample orders, sample terminal references and simulated payments only. For an actual restaurant pilot, use the private staging path and the approved payment and fiscal integrations.
