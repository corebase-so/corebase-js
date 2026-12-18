// Corebase's own test, copied into packages/core/realtime-js/test by
// scripts/sync-upstream.mjs (see patchRealtimeAuthWhileJoining there).
//
// A page subscribes before its session has been read: the join leaves with
// only the API key, and the token arrives while the server has not answered
// the join yet. Upstream sends tokens only to joined channels, and on the join
// reply sees an unchanged token, so the channel stays anonymous and row level
// security hides every row. The token must reach the channel after the join.
import { describe, expect, test, vi } from 'vitest'
import { setupRealtimeTest } from './helpers/setup'
import { utils } from './helpers/auth'

describe('a token that arrives while the channel is joining', () => {
  test('is sent to the channel once the join is answered', async () => {
    let token: string | null = null
    let answerJoin: (() => void) | null = null
    const testSetup = setupRealtimeTest({
      accessToken: async () => token,
      socketHandlers: {
        phx_join: (socket, message) => {
          const msg = JSON.parse(message as string)
          answerJoin = () =>
            socket.send(JSON.stringify({
              topic: msg.topic,
              event: 'phx_reply',
              payload: { status: 'ok', response: { postgres_changes: [] } },
              ref: msg.ref,
              join_ref: msg.join_ref,
            }))
        },
      },
    })

    let subscribed = false
    const channel = testSetup.client.channel('page')
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') subscribed = true
    })

    // The join is out, without a token.
    await vi.waitFor(() => expect(answerJoin).not.toBeNull())
    const join = testSetup.emitters.message.mock.calls.find(([, event]) => event === 'phx_join')!
    expect(join[2].access_token).toBeUndefined()

    // The session is read while the server has not answered yet
    // (CorebaseClient does this on INITIAL_SESSION).
    token = utils.generateJWT('1h')
    await testSetup.client.setAuth(token)

    answerJoin!()
    await vi.waitFor(() => expect(subscribed).toBe(true))
    await vi.waitFor(() =>
      expect(testSetup.emitters.message).toHaveBeenCalledWith('realtime:page', 'access_token', { access_token: token })
    )

    testSetup.cleanup()
  })

  test('is not sent twice when the channel is already joined', async () => {
    const testSetup = setupRealtimeTest()
    const channel = testSetup.client.channel('page')
    let subscribed = false
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') subscribed = true
    })
    await vi.waitFor(() => expect(subscribed).toBe(true))

    const token = utils.generateJWT('1h')
    await testSetup.client.setAuth(token)
    await vi.waitFor(() =>
      expect(testSetup.emitters.message).toHaveBeenCalledWith('realtime:page', 'access_token', { access_token: token })
    )
    const pushes = testSetup.emitters.message.mock.calls.filter(([, event]) => event === 'access_token')
    expect(pushes).toHaveLength(1)

    testSetup.cleanup()
  })
})
