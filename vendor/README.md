# Vendored libraries

Served from our own site instead of public CDNs (unpkg, gstatic): no failures when a CDN is slow or down,
and one fewer connection on first load. Exact versions — update them on purpose, together.

| File | Version | Source |
|---|---|---|
| react.production.min.js | react 18.3.1 | https://unpkg.com/react@18.3.1/umd/react.production.min.js |
| react-dom.production.min.js | react-dom 18.3.1 | https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js |
| htm.umd.js | htm 3.1.1 | https://unpkg.com/htm@3.1.1/dist/htm.umd.js |
| firebase-app-compat.js | firebase 10.14.1 | https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js |
| firebase-auth-compat.js | firebase 10.14.1 | https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js |
| firebase-firestore-compat.js | firebase 10.14.1 | https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js |
