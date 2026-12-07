import * as dotenv from "dotenv";

// Load environment before anything reads process.env.
dotenv.config();

import { RealDiscordSource } from "./discord/real.js";
import { MockDiscordSource } from "./discord/mock.js";
import { DiscordSource } from "./discord/interface.js";
import { DiscordMcpServer } from "./mcp/server.js";
import { errorMessage } from "./utils.js";

function parsePort(args: string[]): number {
  const portIdx = args.indexOf("--port");
  if (portIdx === -1) return 3333;
  const port = parseInt(args[portIdx + 1], 10);
  if (Number.isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port: ${args[portIdx + 1]}`);
  }
  return port;
}

async function main() {
  const isMock = process.env.MOCK === "1";

  const discord: DiscordSource = isMock ? new MockDiscordSource() : new RealDiscordSource();

  try {
    console.error(`[System] Running in ${isMock ? "MOCK" : "REAL"} mode`);
    await discord.login();

    const server = new DiscordMcpServer(discord, isMock);

    const args = process.argv.slice(2);
    if (args.includes("--http")) {
      const port = parsePort(args);
      await server.createHttpServer(port);
    } else {
      await server.createStdioServer();
    }

    let shuttingDown = false;
    const shutdown = async (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.error(`[System] ${signal} received, shutting down...`);
      try {
        await discord.logout();
      } catch (error) {
        console.error(`[System] Error during logout: ${errorMessage(error)}`);
      }
      process.exit(0);
    };
    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));
  } catch (error) {
    console.error("[System] Failed to start server:", errorMessage(error));
    process.exit(1);
  }
}

main();