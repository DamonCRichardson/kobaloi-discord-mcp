import { RealDiscordSource } from "./discord/real.js";
import { MockDiscordSource } from "./discord/mock.js";
import { DiscordMcpServer } from "./mcp/server.js";

async function main() {
  const isMock = process.env.MOCK === "1";
  let discord;

  if (isMock) {
    console.error("[System] Running in MOCK mode");
    discord = new MockDiscordSource();
  } else {
    console.error("[System] Running in REAL mode");
    discord = new RealDiscordSource();
  }

  try {
    await discord.login();
    const server = new DiscordMcpServer(discord, isMock);
    
    const args = process.argv.slice(2);
    const httpIdx = args.indexOf('--http');
    
    if (httpIdx !== -1) {
        const portIdx = args.indexOf('--port');
        const port = portIdx !== -1 ? parseInt(args[portIdx + 1], 10) : 3333;
        console.error(`[System] Running in HTTP mode on port ${port}`);
        await server.createHttpServer(port);
    } else {
        await server.createStdioServer();
    }
  } catch (error) {
    console.error("[System] Failed to start server:", error);
    process.exit(1);
  }
}

main();
