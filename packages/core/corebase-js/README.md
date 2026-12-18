# @corebase-so/corebase-js

Corebase client: database, auth, realtime and storage in one object.

Part of the Corebase SDK. `@corebase-so/corebase-js` brings the database, auth,
realtime and storage clients together in one object; most apps
install that one (and `@corebase-so/ssr` for server-side rendering) rather than
this package on its own. Documentation: https://corebase.so/docs

```bash
npm install @corebase-so/corebase-js
```

```js
import { createClient } from '@corebase-so/corebase-js'

const corebase = createClient('https://<ref>.corebase.so', '<anon key>')
const { data, error } = await corebase.from('todos').select('*')
```

`createClient` returns a `CorebaseClient`; its options type is
`CorebaseClientOptions`.

## Licence

MIT, see `LICENSE`.
