/* Copy to config.js and include before src/lib/platform.js to override endpoints.
   Leave values empty for the offline-first defaults. */
window.ICEFIRE_CONFIG = {
  serverUrl: "",       // ws(s)://host/rpc
  uploadUrl: "",       // https://host/api/upload
  corsProxy: "",       // optional prefix for cross-origin URL imports
  textEndpoint: "",    // optional OpenAI-compatible /chat/completions base URL
  imageEndpoint: "",   // optional OpenAI-compatible /images/generations base URL
};
