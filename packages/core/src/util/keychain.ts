import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { sha1 } from './text';

/** A place outside the database for secrets. */
export interface SecretVault {
  readonly available: boolean;
  get(name: string): string | null;
  /** Throws when the secret could not be stored. */
  set(name: string, value: string): void;
  delete(name: string): void;
}

const TOOL = '/usr/bin/security';
const SERVICE = 'Memory-Catch';

/** Quotes a word for the interactive mode of `security`, which splits words like a shell. */
const quote = (value: string) => `"${value.replace(/(["\\])/g, '\\$1')}"`;

/** Secrets are stored encoded: the tool prints anything but plain ASCII as hex, and quoting rules never matter. */
const ENCODED = 'b64:';
const encode = (value: string) => ENCODED + Buffer.from(value, 'utf8').toString('base64');
const decode = (stored: string) => (stored.startsWith(ENCODED) ? Buffer.from(stored.slice(ENCODED.length), 'base64').toString('utf8') : stored);

export interface MacKeychainOptions {
  /** Keeps the secrets of several data folders apart (a demo must not touch the keys of the real one). */
  scope?: string;
  /** A specific keychain file; the user's login keychain when omitted. */
  file?: string;
  platform?: NodeJS.Platform;
}

/**
 * The macOS keychain, through the system's own `security` tool. Secrets are passed on standard input, never
 * as an argument (arguments are visible to other programs while the command runs).
 */
export class MacKeychain implements SecretVault {
  readonly available: boolean;
  private readonly cache = new Map<string, string | null>();

  constructor(private readonly options: MacKeychainOptions = {}) {
    this.available = (options.platform ?? process.platform) === 'darwin' && existsSync(TOOL);
  }

  /** The entry's name in the keychain: one per secret and data folder. */
  private account(name: string): string {
    return this.options.scope ? `${name}@${sha1(this.options.scope).slice(0, 8)}` : name;
  }

  get(name: string): string | null {
    if (!this.available) return null;
    const cached = this.cache.get(name);
    if (cached !== undefined) return cached;
    let value: string | null;
    try {
      value = decode(this.run(['find-generic-password', '-s', SERVICE, '-a', this.account(name), '-w', ...this.where()]).replace(/\n$/, '')) || null;
    } catch {
      return null; // not stored, or the keychain is locked: ask again next time
    }
    this.cache.set(name, value);
    return value;
  }

  set(name: string, value: string): void {
    const command = ['add-generic-password', '-U', '-s', quote(SERVICE), '-a', quote(this.account(name)), '-w', quote(encode(value)), ...this.where().map(quote)].join(' ');
    this.run(['-i'], `${command}\n`);
    this.cache.delete(name);
    // the interactive mode reports success even when a command failed
    if (this.get(name) !== value) throw new Error('没能写进系统钥匙串');
  }

  delete(name: string): void {
    this.cache.delete(name);
    try {
      this.run(['delete-generic-password', '-s', SERVICE, '-a', this.account(name), ...this.where()]);
    } catch {
      // was not there
    }
  }

  private where(): string[] {
    return this.options.file ? [this.options.file] : [];
  }

  private run(args: string[], input?: string): string {
    return execFileSync(TOOL, args, { input, encoding: 'utf8', timeout: 20_000, stdio: ['pipe', 'pipe', 'ignore'] });
  }
}
