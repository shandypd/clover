import { z } from 'zod'

/** Rounds for a new file. An older file says how many it took, so this can go up. */
const ITERATIONS = 600_000
const FORMAT = 'clover-backup'
/** The version of the outer, readable part of the file. What is inside has its own. */
const VERSION = 1

const base64 = z.base64().min(1)
/**
 * The outer part: AES-256-GCM with a key made from the password by PBKDF2, both the browser's own.
 * Anyone can change it, so the rounds are limited: too few is no file of ours, and too many would
 * keep the phone busy for minutes.
 */
const envelopeSchema = z.strictObject({
  format: z.literal(FORMAT),
  version: z.literal(VERSION),
  key: z.literal('PBKDF2-SHA-256'),
  iterations: z.number().int().min(100_000).max(10_000_000),
  cipher: z.literal('AES-256-GCM'),
  salt: base64,
  iv: base64,
  data: base64,
})
const newerSchema = z.looseObject({
  format: z.literal(FORMAT),
  version: z.number().int().gt(VERSION),
})

export class BackupError extends Error {}

export const newerError = () =>
  new BackupError('This backup is from a newer version. Update the app first.')

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const bytes = new TextEncoder().encode(password.normalize('NFC'))
  const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptText(
  text: string,
  password: string,
  iterations = ITERATIONS,
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, iterations)
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(text),
  )
  const envelope: z.infer<typeof envelopeSchema> = {
    format: FORMAT,
    version: VERSION,
    key: 'PBKDF2-SHA-256',
    iterations,
    cipher: 'AES-256-GCM',
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(data)),
  }
  return JSON.stringify(envelope)
}

export async function decryptText(file: string, password: string): Promise<string> {
  let json: unknown
  try {
    json = JSON.parse(file)
  } catch {
    // Cut short, such as by a download that stopped, it still names itself at the start.
    if (file.includes(FORMAT)) throw new BackupError('This backup file is damaged.')
    throw new BackupError('This is not a Clover backup file.')
  }
  const header = z.looseObject({ format: z.literal(FORMAT) }).safeParse(json)
  if (!header.success) throw new BackupError('This is not a Clover backup file.')
  if (newerSchema.safeParse(json).success) throw newerError()
  const envelope = envelopeSchema.safeParse(json)
  if (!envelope.success) throw new BackupError('This backup file is damaged.')

  const { iterations, salt, iv, data } = envelope.data
  try {
    const key = await deriveKey(password, fromBase64(salt), iterations)
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(iv) },
      key,
      fromBase64(data),
    )
    return new TextDecoder().decode(plain)
  } catch {
    // The browser gives the same answer to both, so neither can be ruled out.
    throw new BackupError('Wrong password, or the file is damaged.')
  }
}
