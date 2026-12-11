import { rejects } from "node:assert/strict";
import { format } from "node:util";
import { expect } from "chai";
import axios, { AxiosAdapter } from "axios";
import { ApiResult, API_FAILED, IBaseError } from "./apiinterfaces.js";
import { getJson, postJson } from "./apirequests.js";
import { IErrorHandler, registerErrorHandler, removeErrorHandler } from "./errorhandler.js";

describe("legacy API HTTP responses", () => {
  const path = "/api/process/linkreportdraft";
  const message = "The document is archived. (Document ID: 123)";
  let originalAdapter: typeof axios.defaults.adapter;
  let calls: { error: IBaseError; path: string; showErrorModal?: boolean }[];
  let handler: IErrorHandler;

  beforeEach(() => {
    originalAdapter = axios.defaults.adapter;
    calls = [];
    handler = { handleError: (error, requestPath, showErrorModal) => calls.push({ error, path: requestPath, showErrorModal }) };
    registerErrorHandler(handler);
  });

  afterEach(() => {
    axios.defaults.adapter = originalAdapter;
    removeErrorHandler(handler);
  });

  function respond(status: number, data: unknown): void {
    const adapter: AxiosAdapter = (config) => Promise.resolve({ status, statusText: "", data, headers: {}, config });
    axios.defaults.adapter = adapter;
  }

  it("logs validation details without POST response values", async () => {
    respond(ApiResult.API_OK, { type: "OK", result: "invalid result marker", document: { description: "response body marker" } });
    const logs: string[] = [];
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(format(...args));
    };
    try {
      const result = await postJson(path, { moduleId: 1 }, { accessToken: "test-token", showErrorModal: false });
      expect(result).to.deep.equal({ type: API_FAILED, result: ApiResult.API_ERROR_UNKNOWN });
    } finally {
      console.error = originalConsoleError;
    }
    expect(logs).to.have.length(1);
    expect(logs[0]).to.contain("result (number.base)");
    expect(logs[0]).not.to.contain("invalid result marker");
    expect(logs[0]).not.to.contain("response body marker");
  });

  for (const [method, request] of [
    ["GET", getJson],
    ["POST", postJson],
  ] as const) {
    describe(method, () => {
      for (const status of [ApiResult.API_INVALID, ApiResult.API_NOTFOUND, ApiResult.API_ERROR]) {
        it(`preserves document error details for HTTP ${status}`, async () => {
          respond(status, { type: API_FAILED, result: status, errorMessage: message, errorCode: "REPORT_TEMPLATE_NOT_RELEASED" });
          const result = await request(path, { moduleId: 1 }, { accessToken: "test-token", showErrorModal: false });
          expect(result).to.deep.equal({ type: API_FAILED, result: status, errorMessage: message, errorCode: "REPORT_TEMPLATE_NOT_RELEASED" });
          expect(calls).to.deep.equal([{ error: result, path, showErrorModal: false }]);
        });
      }

      for (const [name, body] of [
        ["null", null],
        ["HTML", "<html>Proxy failure</html>"],
        ["array", []],
        ["missing fields", {}],
        ["invalid field types", { errorMessage: { text: message }, errorCode: 123 }],
      ] as const) {
        it(`keeps the existing fallback for ${name}`, async () => {
          respond(ApiResult.API_INVALID, body);
          const result = await request(path, { moduleId: 1 }, { accessToken: "test-token", showErrorModal: true });
          expect(result).to.deep.equal({ type: API_FAILED, result: ApiResult.API_INVALID });
          expect(calls).to.deep.equal([{ error: result, path, showErrorModal: true }]);
        });
      }

      it("uses the HTTP status and failure type instead of untrusted body fields", async () => {
        respond(ApiResult.API_FORBIDDEN, { type: "OK", result: ApiResult.API_OK, errorMessage: message, errorCode: "FORBIDDEN", extra: "ignored" });
        const result = await request(path, { moduleId: 1 }, { accessToken: "test-token" });
        expect(result).to.deep.equal({ type: API_FAILED, result: ApiResult.API_FORBIDDEN, errorMessage: message, errorCode: "FORBIDDEN" });
        expect(calls).to.have.length(1);
      });

      it("returns successful response data without invoking an error handler", async () => {
        const data = { type: "OK", result: ApiResult.API_OK, document: { roxFileId: 123 } };
        respond(ApiResult.API_OK, data);
        expect(await request(path, { moduleId: 1 }, { accessToken: "test-token" })).to.equal(data);
        expect(calls).to.have.length(0);
      });

      it("preserves successful payloads that omit an envelope field", async () => {
        for (const data of [
          { result: ApiResult.API_OK, records: [{ id: 1 }] },
          { type: "OK", records: [{ id: 1 }] },
        ]) {
          respond(ApiResult.API_OK, data);
          expect(await request(path, { moduleId: 1 }, { accessToken: "test-token" })).to.equal(data);
        }
        expect(calls).to.have.length(0);
      });

      for (const [label, body] of [
        ["missing body", undefined],
        ["non-object body", []],
        ["non-numeric result", { type: "OK", result: "200" }],
        ["non-string type marker", { type: 200, result: ApiResult.API_OK }],
      ] as const) {
        it(`fails the request for a successful HTTP status with a ${label}`, async () => {
          respond(ApiResult.API_OK, body);
          const reply = request(path, { moduleId: 1 }, { accessToken: "test-token", showErrorModal: false });
          if (method === "GET") {
            await rejects(reply, /Invalid legacy API response body/);
            expect(calls).to.have.length(0);
          } else {
            const error = { type: API_FAILED, result: ApiResult.API_ERROR_UNKNOWN };
            expect(await reply).to.deep.equal(error);
            expect(calls).to.deep.equal([{ error, path, showErrorModal: false }]);
          }
        });
      }
    });
  }
});
