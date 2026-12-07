import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "child_process";

async function runSmokeTest() {
  console.log("Starting smoke test...");

  // Spawn the server process
  const serverProcess = spawn("npm", ["run", "start:mock"], {
    env: { ...process.env, MOCK: "1" },
    stdio: ["pipe", "pipe", "pipe"]
  });

  // Capture server logs
  serverProcess.stderr.on("data", (data) => {
    console.error(`[Server Error] ${data}`);
  });

  // Create a transport that connects to the spawned process
  // However, StdioClientTransport is designed to spawn its own process.
  // To connect to an ALREADY spawned process, we might need a different approach
  // or just use StdioClientTransport with the command.
  
  // Actually, StdioClientTransport is perfect here.
  // It will spawn the process for us.
  
  const transport = new StdioClientTransport({
    command: "npm",
    args: ["run", "start:mock"],
    env: { ...process.env, MOCK: "1" }
  });

  const client = new Client({
    name: "smoke-test-client",
    version: "1.0.0"
  }, {
    capabilities: {}
  });

  try {
    console.log("Connecting to server...");
    await client.connect(transport);
    console.log("Connected!");

    console.log("Testing list_tools...");
    const toolsResult = await client.listTools();
    console.log("Tools listed successfully.");
    if (toolsResult.tools.length === 0) {
      throw new Error("No tools found!");
    }

    console.log("Testing list_resources...");
    const resourcesResult = await client.listResources();
    console.log("Resources listed successfully.");
    if (resourcesResult.resources.length === 0) {
      throw new Error("No resources found!");
    }

    console.log("Smoke test passed! ✅");
    process.exit(0);
  } catch (error) {
    console.error("Smoke test failed! ❌");
    console.error(error);
    process.exit(1);
  } finally {
    await client.close();
  }
}

runSmokeTest();
