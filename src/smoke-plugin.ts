import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/**
 * Smoke test for the Agent Plugins server bundle (dist/plugin/server.cjs).
 *
 * The bundle is what plugin clients actually run: they download the
 * repository and execute mcp.json's command without npm install or a build,
 * so this test verifies the committed, self-contained bundle starts and
 * completes a real MCP handshake over stdio.
 */
async function runSmokeTest() {
  console.log("Starting plugin bundle smoke test...");

  const transport = new StdioClientTransport({
    command: "node",
    args: ["dist/plugin/server.cjs"],
    // Mirror the plugin runtime: mock mode needs no Discord token, and
    // PLUGIN_ROOT/PLUGIN_DATA are what compliant clients provide to every
    // plugin subprocess.
    env: { ...process.env, MOCK: "1", PLUGIN_ROOT: process.cwd() },
  });

  const client = new Client(
    { name: "plugin-smoke-client", version: "1.0.0" },
    { capabilities: {} },
  );

  try {
    console.log("Connecting to plugin bundle...");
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

    console.log("Plugin bundle smoke test passed! ✅");
    process.exit(0);
  } catch (error) {
    console.error("Plugin bundle smoke test failed! ❌");
    console.error(error);
    process.exit(1);
  } finally {
    await client.close();
  }
}

runSmokeTest();