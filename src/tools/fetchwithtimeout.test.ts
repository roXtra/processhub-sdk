import { rejects } from "node:assert/strict";
import { expect } from "chai";
import { AxiosError, type AxiosAdapter } from "axios";
import fetchWithTimeout from "./fetchwithtimeout.js";

describe("sdk", function () {
  describe("tools", function () {
    describe("fetchWithTimeout", function () {
      const url = "https://example.test";

      it("should throw error if url is not reachable", async () => {
        const error = new AxiosError("Connection refused", "ECONNREFUSED");
        await rejects(fetchWithTimeout(url, { adapter: () => Promise.reject(error) }), (actualError) => actualError === error);
      });

      it("should throw error if timeout occurred", async () => {
        const timeout = 2000;
        const adapter: AxiosAdapter = (config) => {
          expect(config.timeout).to.equal(timeout);
          return Promise.reject(new AxiosError("Timeout", AxiosError.ECONNABORTED));
        };

        await rejects(fetchWithTimeout(url, { adapter }, timeout), { message: `Request timed out: Request was to url ${url} with timeout ${timeout}` });
      });

      it("should resolve if url is reachable", async () => {
        const response = await fetchWithTimeout(url, {
          adapter: (config) => Promise.resolve({ status: 200, statusText: "OK", data: "ok", headers: {}, config }),
        });
        expect(response.status).to.equal(200);
      });
    });
  });
});
