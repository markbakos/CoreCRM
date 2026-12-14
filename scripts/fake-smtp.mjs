import { createServer } from "node:net";

// A tiny SMTP server for tests: records every message and can require a login.
export async function startFakeSmtp({ user = "mailer", pass = "s3cret" } = {}) {
  const messages = [];
  const server = createServer((socket) => {
    let data = null;
    let buffer = "";
    let from = "";
    let to = [];
    const send = (line) => socket.write(`${line}\r\n`);
    send("220 fake ESMTP");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (data !== null) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          messages.push({ from, to, raw: data });
          data = null;
          send("250 queued");
          continue;
        }
        const newline = buffer.indexOf("\r\n");
        if (newline < 0) return;
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO" || verb === "HELO") {
          socket.write("250-fake\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n");
        } else if (line.toUpperCase().startsWith("AUTH PLAIN")) {
          const [, login, password] = Buffer.from(line.split(" ")[2], "base64")
            .toString()
            .split("\0");
          send(
            login === user && password === pass
              ? "235 ok"
              : "535 5.7.8 bad credentials",
          );
        } else if (verb === "MAIL") {
          from = /<(.*)>/.exec(line)?.[1] ?? "";
          to = [];
          send("250 ok");
        } else if (verb === "RCPT") {
          to.push(/<(.*)>/.exec(line)?.[1] ?? "");
          send("250 ok");
        } else if (verb === "DATA") {
          data = "";
          send("354 go");
        } else if (verb === "QUIT") {
          send("221 bye");
          socket.end();
        } else send("250 ok");
      }
    });
    socket.on("error", () => undefined);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    user,
    pass,
    messages,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
