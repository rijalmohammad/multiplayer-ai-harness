import { config } from "./config.js";
import { prisma } from "./db.js";
import { createAppServer } from "./server.js";

const app = createAppServer();

app.server.listen(config.port, "0.0.0.0", () => {
  console.log(`server listening on :${config.port}`);
});

async function shutdown() {
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
