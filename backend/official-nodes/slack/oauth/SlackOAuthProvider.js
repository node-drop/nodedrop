/**
 * Slack OAuth Provider
 * This provider is automatically registered when the Slack node is loaded
 */

const axios = require("axios");

module.exports = {
  name: "slack",
  displayName: "Slack",
  authorizationEndpoint: "https://slack.com/oauth/v2/authorize",
  tokenEndpoint: "https://slack.com/api/oauth.v2.access",
  userInfoEndpoint: "https://slack.com/api/auth.test",
  scopes: [
    "chat:write",
    "channels:read",
    "channels:history",
    "users:read",
  ],
  scopeSeparator: ",",
  icon: "💬",
  color: "#4A154B",

  getAuthorizationUrl({ clientId, redirectUri, state, scopes }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: (scopes || this.scopes).join(","),
      user_scope: "",
    });
    return `${this.authorizationEndpoint}?${params.toString()}`;
  },

  async exchangeCodeForTokens({ code, clientId, clientSecret, redirectUri }) {
    try {
      const response = await axios.post(
        this.tokenEndpoint,
        new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
        }).toString(),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }
      );

      if (!response.data.ok) {
        throw new Error(response.data.error || "Failed to exchange code for tokens");
      }

      return {
        accessToken: response.data.access_token,
        refreshToken: response.data.refresh_token,
        expiresIn: response.data.expires_in,
        tokenType: response.data.token_type || "Bearer",
      };
    } catch (error) {
      throw new Error(`Slack token exchange failed: ${error.message}`);
    }
  },

  async refreshAccessToken({ refreshToken, clientId, clientSecret }) {
    try {
      const response = await axios.post(
        "https://slack.com/api/oauth.v2.access",
        new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }
      );

      if (!response.data.ok) {
        throw new Error(response.data.error || "Failed to refresh token");
      }

      return {
        accessToken: response.data.access_token,
        refreshToken: response.data.refresh_token || refreshToken,
        expiresIn: response.data.expires_in,
      };
    } catch (error) {
      throw new Error(`Slack token refresh failed: ${error.message}`);
    }
  },

  async testConnection({ accessToken }) {
    try {
      const response = await axios.post(
        this.userInfoEndpoint,
        {},
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
        }
      );

      if (!response.data.ok) {
        return {
          success: false,
          message: response.data.error || "Connection test failed",
        };
      }

      return {
        success: true,
        message: `Connected to ${response.data.team} as ${response.data.user}`,
        userInfo: response.data,
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || "Connection test failed",
      };
    }
  },
};
