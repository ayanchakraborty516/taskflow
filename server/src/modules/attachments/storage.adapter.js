import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import env from '../../config/env.js';

const sha256Hex = data => crypto.createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

/**
 * Local filesystem adapter for development and automated tests.
 * Uses UUID-derived keys and strict path-containment validation to prevent traversal.
 */
export class LocalStorageAdapter {
  constructor(baseDir = env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads')) {
    this.baseDir = path.resolve(baseDir);
  }

  _resolveSafePath(storageKey) {
    if (!storageKey || typeof storageKey !== 'string' || storageKey.includes('\0')) {
      throw new Error('INVALID_STORAGE_KEY');
    }
    const normalized = path.basename(storageKey);
    if (normalized !== storageKey || normalized === '.' || normalized === '..') {
      throw new Error('INVALID_STORAGE_KEY');
    }
    const full = path.resolve(this.baseDir, normalized);
    if (!full.startsWith(this.baseDir + path.sep)) {
      throw new Error('PATH_TRAVERSAL_BLOCKED');
    }
    return full;
  }

  async putObject({ storageKey, buffer }) {
    await fs.mkdir(this.baseDir, { recursive: true });
    const target = this._resolveSafePath(storageKey);
    await fs.writeFile(target, buffer, { flag: 'wx' });
    return { storageKey };
  }

  async getObject({ storageKey }) {
    const target = this._resolveSafePath(storageKey);
    return fs.readFile(target);
  }

  async deleteObject({ storageKey }) {
    const target = this._resolveSafePath(storageKey);
    try {
      await fs.unlink(target);
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
}

/**
 * Zero-dependency S3-compatible storage adapter using AWS Signature Version 4.
 * Works with Cloudflare R2, Backblaze B2, MinIO, Supabase Storage, and AWS S3.
 */
export class S3CompatibleStorageAdapter {
  constructor({
    bucket = env.S3_BUCKET,
    region = env.S3_REGION || 'auto',
    endpoint = env.S3_ENDPOINT,
    accessKeyId = env.S3_ACCESS_KEY_ID,
    secretAccessKey = env.S3_SECRET_ACCESS_KEY,
    timeoutMs = 15000,
  } = {}) {
    this.bucket = bucket;
    this.region = region;
    this.endpoint = endpoint?.replace(/\/+$/, '');
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.timeoutMs = timeoutMs;
  }

  _buildUrl(storageKey) {
    if (!this.bucket || !this.endpoint || !this.accessKeyId || !this.secretAccessKey) {
      throw new Error('S3_STORAGE_NOT_CONFIGURED');
    }
    const safeKey = encodeURIComponent(storageKey).replace(/%2F/g, '/');
    return new URL(`${this.endpoint}/${encodeURIComponent(this.bucket)}/${safeKey}`);
  }

  _signRequest(method, url, payloadBuffer, contentType = null) {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(payloadBuffer || '');

    const headers = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    if (contentType) {
      headers['content-type'] = contentType;
    }

    const sortedKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedKeys.map(k => `${k}:${headers[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      method,
      url.pathname,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const scope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      scope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmac(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmac(kDate, this.region);
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto
      .createHmac('sha256', kSigning)
      .update(stringToSign)
      .digest('hex');

    headers.authorization = `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return headers;
  }

  async putObject({ storageKey, buffer, mimeType }) {
    const url = this._buildUrl(storageKey);
    const headers = this._signRequest('PUT', url, buffer, mimeType);
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: buffer,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`S3_PUT_FAILED: HTTP ${res.status}`);
    }
    return { storageKey };
  }

  async getObject({ storageKey }) {
    const url = this._buildUrl(storageKey);
    const headers = this._signRequest('GET', url, '');
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`S3_GET_FAILED: HTTP ${res.status}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  async deleteObject({ storageKey }) {
    const url = this._buildUrl(storageKey);
    const headers = this._signRequest('DELETE', url, '');
    const res = await fetch(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`S3_DELETE_FAILED: HTTP ${res.status}`);
    }
  }
}

export const createStorageAdapter = () => {
  if (env.STORAGE_PROVIDER === 's3') {
    return new S3CompatibleStorageAdapter();
  }
  return new LocalStorageAdapter();
};

export const storageAdapter = createStorageAdapter();
export default storageAdapter;
