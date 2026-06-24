const http = require("http");
const os = require("os");

const PORT = process.env.PORT || 4001;
const SERVICE_NAME = process.env.SERVICE_NAME || "user-service";

const users = {
  "1": { id: "1", name: "Sreehari", email: "sree@example.com" },
  "2": { id: "2", name: "Ann", email: "ann@example.com" },
};

const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");

  if (req.url === "/health") {
    return res.end(JSON.stringify({ ok: true }));
  }

  // GET /users/1
  const match = req.url.match(/^\/users\/(\w+)$/);
  if (match) {
    const user = users[match[1]];
    if (!user) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: "user not found" }));
    }
    return res.end(JSON.stringify({ servedByPod: os.hostname(), user }));
  }

  res.statusCode = 404;
  res.end(JSON.stringify({ error: "route not found" }));
});

server.listen(PORT, () => {
  console.log(`${SERVICE_NAME} on port ${PORT} (pod: ${os.hostname()})`);
});
