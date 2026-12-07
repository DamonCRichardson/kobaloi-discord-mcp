import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { EventEmitter } from 'events';

async function main() {
    const client = new Client({
        name: "test-client",
        version: "1.0.0"
    }, {
        capabilities: {}
    });
    
    console.log("Is client an instance of EventEmitter?", client instanceof EventEmitter);
    console.log("Does client have 'on' method?", typeof client.on === 'function');
}

main().catch(console.error);
