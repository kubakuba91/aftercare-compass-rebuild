// Thin node:http adapter around the engine. Reads at most 32 KiB + 1 bytes.
import { createServer, type Server } from 'node:http';
import { MAX_BODY_BYTES, type Engine } from './engine.ts';

export function createHttpServer(engine: Engine): Server {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const out = engine.handle({
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        body: Buffer.concat(chunks),
        bodyTooLarge: tooLarge,
      });
      if (out.drop) {
        // Fault simulation: committed but the response never reaches the caller.
        res.socket?.destroy();
        return;
      }
      res.writeHead(out.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(out.body);
    });
  });
}
