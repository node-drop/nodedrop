module.exports = {
  name: "jwtSigningKey", displayName: "JWT signing key",
  properties: [{ name: "secret", displayName: "Signing secret", type: "password", required: true, default: "" }]
};
