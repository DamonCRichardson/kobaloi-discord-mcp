import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

async function main() {
    const client = new Client({
        name: "test-client",
        version: "1.0.0"
    }, {
        capabilities: {}
    });
    console.log("Client keys:", Object.keys(client));
    console.log("Is EventEmitter:", client instanceof (require('events').EventEmitter));
}

main().catch(console.error);
