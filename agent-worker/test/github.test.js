import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createPrivateKey, createPublicKey, verify } from "node:crypto";
import { createAppJwt } from "../src/github.js";

function encodePem(label, bytes) {
  const value = Buffer.from(bytes).toString("base64").match(/.{1,64}/g).join("\n");
  return `-----BEGIN ${label}-----\n${value}\n-----END ${label}-----`;
}

test("GitHub App JWT accepts the RSA PKCS#1 key format and signs its claims", async () => {
  const generated = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const pkcs8Pem = encodePem("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", generated.privateKey));
  const privateKey = createPrivateKey(pkcs8Pem);
  const pkcs1Pem = privateKey.export({ format: "pem", type: "pkcs1" }).toString();
  const jwt = await createAppJwt({ GITHUB_APP_ID: "12345", GITHUB_APP_PRIVATE_KEY: pkcs1Pem });
  const [header, payload, signature] = jwt.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  assert.equal(claims.iss, "12345");
  assert.equal(verify("RSA-SHA256", Buffer.from(header + "." + payload), createPublicKey(privateKey), Buffer.from(signature, "base64url")), true);
});
