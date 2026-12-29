import "dotenv/config";
import { createApp } from "./app.js";
import { loadConfig } from "./config/index.js";

const config = loadConfig();
if (!config.admin.enabled) {
  console.warn("Admin area disabled: set ADMIN_USER and ADMIN_PASS (min 12 characters).");
}

createApp(config).listen(config.port, () => {
  console.log(`Listening on port ${config.port} (storage: ${config.r2 ? "r2" : "local"})`);
});
