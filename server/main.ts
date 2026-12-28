import { mkdirSync } from "node:fs";
import { openServer } from "./app.ts";
const directory = process.env.DATA_DIR || "data";
mkdirSync(directory, { recursive: true });
const { app } = openServer(directory + "/swarm.sqlite");
const port = Number(process.env.PORT || 2015);
app.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log("Swarm listening on port " + port),
);
