import { createServer } from "node:http";
import { createApp } from "./app.js";
import { attachSocketServer } from "./realtime/socket.js";

const port = Number(process.env.PORT ?? 3003);

// One HTTP server for both: Express handles the REST routes, Socket.IO the websocket.
const server = createServer(createApp());
attachSocketServer(server);

server.listen(port, () => {
  console.log(`express realtime-chat listening on http://localhost:${port}`);
});
