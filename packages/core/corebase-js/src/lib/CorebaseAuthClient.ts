import { AuthClient } from '@corebase-so/auth-js'
import { CorebaseAuthClientOptions } from './types'

export class CorebaseAuthClient extends AuthClient {
  constructor(options: CorebaseAuthClientOptions) {
    super(options)
  }
}
