const jwt = require("jsonwebtoken");
module.exports = {
  name: "jwt-auth", displayName: "JWT Auth", version: 1, group: ["transform"],
  description: "Sign or verify an HS256 token using a saved signing key.",
  inputs: ["main"], outputs: ["main"], defaults: { name: "JWT Auth", operation: "verify" },
  credentials: [{ name: "jwtSigningKey", required: true }],
  properties: [
    { name: "authentication", displayName: "Signing key", type: "credential", allowedTypes: ["jwtSigningKey"], required: true, default: "" },
    { name: "operation", displayName: "Operation", type: "options", default: "verify", options: [
      { name: "Verify", value: "verify" }, { name: "Sign", value: "sign" }
    ] }
  ],
  async execute(input) {
    const { secret } = await this.getCredentials("jwtSigningKey");
    if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) throw new Error("A signing key of at least 32 bytes is required");
    const operation = this.getNodeParameter("operation") ?? "verify";
    return [{ main: (input.main?.[0] ?? []).map(({ json }) => {
      if (operation === "sign") return { json: { token: jwt.sign(json, secret, { algorithm: "HS256", expiresIn: "1h" }) } };
      if (operation !== "verify") throw new Error("Unknown JWT operation");
      return { json: { claims: jwt.verify(json.token, secret, { algorithms: ["HS256"] }) } };
    }) }];
  }
};
