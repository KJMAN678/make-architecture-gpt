import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { test as base, expect } from '@playwright/test'

export { expect }
const binary = resolve('..', 'make-architecture-gpt')

// Exercise the compiled binary as a desktop MCP client would, without touching
// the user's desktop configuration or invoking external models.
class StdioClient {
  private child: ChildProcessWithoutNullStreams
  private responses = new Map<number, (msg: any) => void>()
  private id = 0
  constructor(home: string) {
    this.child = spawn(binary, ['mcp'], { env: { ...process.env, MAG_HOME: home } })
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const response = JSON.parse(line)
      this.responses.get(response.id)?.(response)
      this.responses.delete(response.id)
    })
    this.child.stderr.pipe(process.stderr)
  }
  rpc(method: string, params: object) {
    const id = ++this.id
    return new Promise<any>((resolve) => {
      this.responses.set(id, resolve)
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }
  async initialize() {
    const r = await this.rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'mag-test', version: '1' },
    })
    expect(r.result.capabilities.tools).toBeDefined()
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    const tools = await this.rpc('tools/list', {})
    expect(tools.result.tools.map((t: any) => t.name)).toContain('save_graph')
  }
  async call(name: string, args: object = {}, error?: RegExp) {
    const r = await this.rpc('tools/call', { name, arguments: args })
    expect(r.error, JSON.stringify(r)).toBeUndefined()
    const body = r.result.content[0].text
    if (error) {
      expect(r.result.isError).toBe(true)
      expect(body).toMatch(error)
      return
    }
    expect(r.result.isError, body).toBeFalsy()
    return JSON.parse(body)
  }
  close() {
    this.child.stdin.end()
  }
}

class Runtime {
  url = ''
  home = ''
  private server?: ChildProcessWithoutNullStreams
  private clientList: StdioClient[] = []
  async start() {
    if (!this.home) this.home = await mkdtemp(join(tmpdir(), 'mag-e2e-'))
    this.server = spawn(binary, ['--no-open', '--port', '0'], {
      env: { ...process.env, MAG_HOME: this.home },
    })
    this.server.stderr.pipe(process.stderr)
    const [data] = await Promise.race([
      once(this.server.stdout, 'data'),
      once(this.server, 'exit').then(([code]) => {
        throw new Error('Server exited ' + code)
      }),
    ])
    this.url = data.toString().trim().split(' ').at(-1)
  }
  async api(op: string, params: object = {}) {
    const r = await fetch(this.url + '/api', {
      method: 'POST',
      headers: { 'X-Mag-Client': 'browser', 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, ...params }),
    })
    if (!r.ok) throw new Error(await r.text())
    return r.json()
  }
  async mcp() {
    const client = new StdioClient(this.home)
    this.clientList.push(client)
    await client.initialize()
    return client
  }
  async file(path: string) {
    return readFile(join(this.home, 'repo', 'architecture', path), 'utf8')
  }
  async stop() {
    if (this.server?.exitCode === null) {
      const exit = once(this.server, 'exit')
      this.server.kill()
      await exit
    }
  }
  async end() {
    this.clientList.forEach((c) => c.close())
    await this.stop()
    if (this.home) await rm(this.home, { recursive: true, force: true })
  }
}

export const test = base.extend<{ app: Runtime }>({
  app: async ({}, use) => {
    const app = new Runtime()
    try {
      await app.start()
      await use(app)
    } finally {
      await app.end()
    }
  },
  page: async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await use(page)
    expect(errors).toEqual([])
  },
})
