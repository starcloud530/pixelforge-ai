/** Real loopback HTTP stalls; no provider credentials or remote service. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { forwardChatCompletion } from "./proxy.js";
import { OpenAiCompatibleProvider, ProviderError } from "./provider.js";

for (const phase of ["headers", "body"] as const) {
  for (const client of ["proxy", "provider"] as const) {
    test(`${client} bounds a stalled ${phase} response`, { timeout: 3000 }, async (t) => {
      let received = 0;
      let releaseClosed: () => void = () => {};
      const firstClosed = new Promise<void>(resolve => { releaseClosed = resolve; });
      const server = createServer((_req, res) => {
        received += 1;
        if (received > 1) {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ choices: [{ message: { content: "recovered" } }] }));
          return;
        }
        res.once("close", releaseClosed);
        if (phase === "body") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.write('{"choices":');
        }
        // Deliberately leave this response unfinished.
      });
      t.after(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert(address && typeof address !== "string");
      const baseUrl = `http://127.0.0.1:${address.port}/v1`;
      if (client === "proxy") {
        const input: Parameters<typeof forwardChatCompletion>[0] & { timeoutMs: number } = {
          body: "{}", env: { PIXELFORGE_AI_API_KEY: "local-test-only", PIXELFORGE_AI_BASE_URL: baseUrl }, timeoutMs: 250,
        };
        const result = await forwardChatCompletion(input);
        assert.equal(result.status, 504);
        assert.match(result.body, /超时/);
        await firstClosed;
        const recovered = await forwardChatCompletion(input);
        assert.equal(recovered.status, 200);
        assert.match(recovered.body, /recovered/);
      } else {
        const options: ConstructorParameters<typeof OpenAiCompatibleProvider>[0] & { timeoutMs: number } = {
          apiKey: "local-test-only", baseUrl, timeoutMs: 250,
        };
        const provider = new OpenAiCompatibleProvider(options);
        await assert.rejects(provider.complete({ model: "test", messages: [], tools: [] }),
          (error: unknown) => error instanceof ProviderError && error.code === "Timeout");
        await firstClosed;
        assert.equal((await provider.complete({ model: "test", messages: [], tools: [] })).text, "recovered");
      }
      assert.equal(received, 2, "the real local server must receive the retry");
    });
  }
}
