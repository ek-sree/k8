const http = require("http");
const os = require("os");

const PORT = process.env.PORT || 4004;
const SERVICE_NAME = process.env.SERVICE_NAME || "payment-service";

const USER_URL = process.env.USER_URL || "http://localhost:4001";

const JWT_SECRET = process.env.JWT_SECRET || "dev-fallback-secret";

function maskSecret(s) {
  if (!s) return "NOT SET";
  return s.slice(0, 3) + "***" + s.slice(-2) + ` (length: ${s.length})`;
}

function getUser(userId) {
  return new Promise((resolve, reject) => {
    http
      .get(`${USER_URL}/users/${userId}`, (r) => {
        let data = "";
        r.on("data", (c) => (data += c));
        r.on("end", () => {
          if (r.statusCode !== 200) return reject(new Error("user lookup failed"));
          resolve(JSON.parse(data));
        });
      })
      .on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");

  if (req.url === "/health") {
    return res.end(JSON.stringify({ ok: true }));
  }

  const match = req.url.match(/^\/pay\/(\w+)$/);
  if (match) {
    try {
      const result = await getUser(match[1]); 
      const payment = {
        servedByPod: os.hostname(),
        message: `Payment done for ${result.user.name}`,
        chargedEmail: result.user.email,
        userServedByPod: result.servedByPod, 
        jwtSecretLoaded: maskSecret(JWT_SECRET),
      };
      return res.end(JSON.stringify(payment, null, 2));
    } catch (e) {
      res.statusCode = 502;
      return res.end(JSON.stringify({ error: e.message, USER_URL }));
    }
  }

  res.statusCode = 404;
  res.end(JSON.stringify({ error: "route not found" }));
});

server.listen(PORT, () => {
  console.log(
    `${SERVICE_NAME} on port ${PORT} (pod: ${os.hostname()}) → USER_URL=${USER_URL}`
  );
});
