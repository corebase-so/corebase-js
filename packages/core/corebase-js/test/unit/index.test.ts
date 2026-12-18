import { createClient } from '../../src/index'
import CorebaseClient from '../../src/CorebaseClient'

// Mock the CorebaseClient constructor
jest.mock('../../src/CorebaseClient')

describe('index module', () => {
  const originalProcess = global.process
  const originalConsole = global.console
  const originalWindow = global.window

  beforeEach(() => {
    jest.clearAllMocks()
    // Reset globals
    delete (global as any).process
    delete (global as any).window
    global.console = { ...originalConsole, warn: jest.fn() }
  })

  afterEach(() => {
    // Restore globals
    if (originalProcess) global.process = originalProcess
    if (originalWindow) global.window = originalWindow
    global.console = originalConsole
  })

  describe('createClient', () => {
    test('should create a new CorebaseClient instance', () => {
      const mockCorebaseClient = CorebaseClient as jest.MockedClass<typeof CorebaseClient>
      mockCorebaseClient.mockImplementation(() => ({}) as any)

      const corebaseUrl = 'https://test.corebase.so'
      const corebaseKey = 'test-key'
      const options = { auth: { autoRefreshToken: false } }

      const client = createClient(corebaseUrl, corebaseKey, options)

      expect(mockCorebaseClient).toHaveBeenCalledWith(corebaseUrl, corebaseKey, options)
      expect(client).toBeDefined()
    })

    test('should create client without options', () => {
      const mockCorebaseClient = CorebaseClient as jest.MockedClass<typeof CorebaseClient>
      mockCorebaseClient.mockImplementation(() => ({}) as any)

      const corebaseUrl = 'https://test.corebase.so'
      const corebaseKey = 'test-key'

      const client = createClient(corebaseUrl, corebaseKey)

      expect(mockCorebaseClient).toHaveBeenCalledWith(corebaseUrl, corebaseKey, undefined)
      expect(client).toBeDefined()
    })

    test('should work with generic types', () => {
      const mockCorebaseClient = CorebaseClient as jest.MockedClass<typeof CorebaseClient>
      mockCorebaseClient.mockImplementation(() => ({}) as any)

      interface TestDatabase {
        public: {
          Tables: {
            users: {
              Row: { id: number; name: string }
              Insert: { name: string }
              Update: { name?: string }
            }
          }
        }
      }

      const corebaseUrl = 'https://test.corebase.so'
      const corebaseKey = 'test-key'

      const client = createClient<TestDatabase>(corebaseUrl, corebaseKey)

      expect(mockCorebaseClient).toHaveBeenCalledWith(corebaseUrl, corebaseKey, undefined)
      expect(client).toBeDefined()
    })
  })

  describe('deprecation warnings', () => {
    test('should show warning for Node.js 18', () => {
      global.process = { version: 'v18.17.0' } as any

      // Re-import to trigger the deprecation check
      jest.resetModules()
      require('../../src/index')

      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('Node.js 20 and below are deprecated')
      )
    })

    test('should show warning for Node.js 20', () => {
      global.process = { version: 'v20.0.0' } as any

      // Re-import to trigger the deprecation check
      jest.resetModules()
      require('../../src/index')

      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('Node.js 20 and below are deprecated')
      )
    })

    test('should not show warning in browser environment', () => {
      global.window = {} as any

      // Re-import to trigger the deprecation check
      jest.resetModules()
      require('../../src/index')

      expect(console.warn).not.toHaveBeenCalled()
    })
  })
})
