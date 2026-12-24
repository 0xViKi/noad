/**
 * A minimal W3C WebDriver client for geckodriver: just what the Firefox
 * end-to-end test needs (no Selenium dependency). Firefox-specific: the
 * `moz/addon/install` endpoint installs the build as a temporary add-on.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

export interface FirefoxOptions {
  firefox: string;
  geckodriver: string;
  prefs: Record<string, string | number | boolean>;
}

export class Firefox {
  readonly #base: string;
  readonly #driver: ChildProcess;
  #session = '';

  private constructor(base: string, driver: ChildProcess) {
    this.#base = base;
    this.#driver = driver;
  }

  static async launch(opts: FirefoxOptions): Promise<Firefox> {
    const port = await freePort();
    // Extension pages are a privileged scope: scripting them needs system access.
    const driver = spawn(
      opts.geckodriver,
      ['--port', String(port), '--log', 'error', '--allow-system-access'],
      {
        stdio: ['ignore', 'ignore', 'inherit'],
      },
    );
    const ff = new Firefox(`http://127.0.0.1:${port}`, driver);
    try {
      await ff.#start(opts);
    } catch (e) {
      driver.kill();
      throw e;
    }
    return ff;
  }

  async #start(opts: FirefoxOptions): Promise<void> {
    for (let i = 0; ; i++) {
      try {
        await fetch(`${this.#base}/status`);
        break;
      } catch (e) {
        if (i > 50) throw e;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const res = (await this.#raw('POST', '/session', {
      capabilities: {
        alwaysMatch: {
          browserName: 'firefox',
          // The TLS test serves a self-signed certificate.
          acceptInsecureCerts: true,
          'moz:firefoxOptions': {
            binary: opts.firefox,
            args: ['-headless'],
            prefs: opts.prefs,
          },
        },
      },
    })) as { sessionId: string };
    this.#session = res.sessionId;
    // A navigation the extension cancels never finishes loading: don't wait forever.
    await this.#cmd('POST', '/timeouts', { pageLoad: 10_000, script: 30_000 });
  }

  async #raw(method: string, path: string, body?: unknown): Promise<unknown> {
    // geckodriver is local: bypass any proxy configured for the test process.
    const res = await fetch(`${this.#base}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json()) as { value: unknown };
    if (!res.ok) {
      const v = json.value as { error?: string; message?: string };
      throw new Error(`WebDriver ${method} ${path}: ${v.error ?? res.status} ${v.message ?? ''}`);
    }
    return json.value;
  }

  #cmd(method: string, path: string, body?: unknown): Promise<unknown> {
    return this.#raw(
      method,
      `/session/${this.#session}${path}`,
      body ?? (method === 'POST' ? {} : undefined),
    );
  }

  /** Installs a packed add-on (.zip/.xpi) temporarily; returns its id. */
  async installAddon(zipPath: string): Promise<string> {
    const addon = (await readFile(zipPath)).toString('base64');
    return (await this.#cmd('POST', '/moz/addon/install', { addon, temporary: true })) as string;
  }

  async goto(url: string): Promise<void> {
    await this.#cmd('POST', '/url', { url });
  }

  /** Waits for a tab whose URL starts with `prefix`, switches to it and returns its handle. */
  async waitForTab(prefix: string, timeoutMs = 10_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const h of (await this.#cmd('GET', '/window/handles')) as string[]) {
        await this.switchTo(h);
        if ((await this.url()).startsWith(prefix)) return h;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`no tab at ${prefix}`);
  }

  async handle(): Promise<string> {
    return (await this.#cmd('GET', '/window')) as string;
  }

  async switchTo(handle: string): Promise<void> {
    await this.#cmd('POST', '/window', { handle });
  }

  /** Switches into child frame number `index` of the current page (null: back to the top). */
  async frame(index: number | null): Promise<void> {
    await this.#cmd('POST', '/frame', { id: index });
  }

  async url(): Promise<string> {
    return (await this.#cmd('GET', '/url')) as string;
  }

  /** Runs `body` as an async function in the page; `args` arrive as `arguments`. */
  async run<T>(body: string, ...args: unknown[]): Promise<T> {
    return await this.#cmd('POST', '/execute/async', {
      script: `const done = arguments[arguments.length - 1];
        (async (...args) => { ${body} })(...Array.prototype.slice.call(arguments, 0, -1))
          .then((v) => done({ ok: true, v }), (e) => done({ ok: false, e: String(e && e.message || e) }));`,
      args,
    }).then((r) => {
      const res = r as { ok: boolean; v?: T; e?: string };
      if (!res.ok) throw new Error(res.e);
      return res.v as T;
    });
  }

  /** Finds an element, waiting for it to appear (pages render after load). */
  async #find(css: string, timeoutMs = 60_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      try {
        const el = (await this.#cmd('POST', '/element', { using: 'css selector', value: css })) as Record<
          string,
          string
        >;
        return el[ELEMENT]!;
      } catch (err) {
        if (Date.now() > deadline || !String(err).includes('no such element')) throw err;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  }

  async click(css: string): Promise<void> {
    await this.#cmd('POST', `/element/${await this.#find(css)}/click`);
  }

  async text(css: string): Promise<string> {
    return (await this.#cmd('GET', `/element/${await this.#find(css)}/text`)) as string;
  }

  /** Presses keys in order (WebDriver key values; "\uE00C" is Escape). */
  async keys(...values: string[]): Promise<void> {
    await this.#cmd('POST', '/actions', {
      actions: [
        {
          type: 'key',
          id: 'keyboard',
          actions: values.flatMap((value) => [
            { type: 'keyDown', value },
            { type: 'keyUp', value },
          ]),
        },
      ],
    });
    await this.#cmd('DELETE', '/actions');
  }

  /** Moves the mouse to a viewport point (a real, trusted event), and clicks there if asked. */
  async mouse(x: number, y: number, click = false): Promise<void> {
    await this.#cmd('POST', '/actions', {
      actions: [
        {
          type: 'pointer',
          id: 'mouse',
          parameters: { pointerType: 'mouse' },
          actions: [
            { type: 'pointerMove', origin: 'viewport', x: Math.round(x), y: Math.round(y) },
            ...(click
              ? [
                  { type: 'pointerDown', button: 0 },
                  { type: 'pointerUp', button: 0 },
                ]
              : []),
          ],
        },
      ],
    });
    await this.#cmd('DELETE', '/actions');
  }

  /** The viewport as a PNG. */
  async screenshot(): Promise<Buffer> {
    return Buffer.from((await this.#cmd('GET', '/screenshot')) as string, 'base64');
  }

  async setWindowSize(width: number, height: number): Promise<void> {
    await this.#cmd('POST', '/window/rect', { width, height });
  }

  async quit(): Promise<void> {
    try {
      await this.#cmd('DELETE', '');
    } finally {
      this.#driver.kill();
    }
  }
}
