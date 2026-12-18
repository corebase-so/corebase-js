# @corebase-so/ssr

Corebase client for server-side rendering frameworks (Next.js, SvelteKit, Remix, ...), sessions in cookies.

Part of the Corebase SDK. `@corebase-so/corebase-js` brings the database, auth,
realtime and storage clients together in one object; most apps
install that one (and `@corebase-so/ssr` for server-side rendering) rather than
this package on its own. Documentation: https://corebase.so/docs

```bash
npm install @corebase-so/ssr
```

```js
import { createBrowserClient, createServerClient } from '@corebase-so/ssr'
```

`createBrowserClient(url, key)` in the browser,
`createServerClient(url, key, { cookies: { getAll, setAll } })` on the server.

## Licence

MIT, see `LICENSE`.
