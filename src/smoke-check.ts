import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

async function runSmokeTest() {
  console.log("Starting smoke test...");

  // StdioClientTransport spawns the server process for us.
  const transport = new StdioClientTransport({
    command: "node",
    args: ["dist/index.js"],
    env: { ...process.env, MOCK: "1" },
  });

  const client = new Client(
    { name: "smoke-test-client", version: "1.0.0" },
    { capabilities: {} },
  );

  try {
    console.log("Connecting to server...");
    await client.connect(transport);
    console.log("Connected!");

    console.log("Testing list_tools...");
    const toolsResult = await client.listTools();
    console.log(`Tools listed successfully (${toolsResult.tools.length} tools).`);
    if (toolsResult.tools.length === 0) {
      throw new Error("No tools found!");
    }

    console.log("Testing list_resources...");
    const resourcesResult = await client.listResources();
    console.log(`Resources listed successfully (${resourcesResult.resources.length} resources).`);
    if (resourcesResult.resources.length === 0) {
      throw new Error("No resources found!");
    }

    console.log("Testing call_tool(list_guilds)...");
    const callResult = await client.callTool({ name: "list_guilds", arguments: {} });
    if (callResult.isError) {
      throw new Error("list_guilds failed");
    }
    console.log("Tool call succeeded.");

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