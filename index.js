const { LavalinkManager } = require("lavalink-client");

client.lavalink = new LavalinkManager({
  nodes: [{
    id: "bebe-free",
    host: process.env.LAVALINK_HOST,
    port: Number(process.env.LAVALINK_PORT),
    authorization: process.env.LAVALINK_PASSWORD,
    secure: process.env.LAVALINK_SECURE === "true"
  }],
  sendToShard: (guildId, payload) =>
    client.guilds.cache.get(guildId)?.shard?.send(payload),
  client: {
    id: client.user.id,
    username: client.user.username
  }
});

client.on("raw", data => client.lavalink.sendRawData(data));

client.once("ready", async () => {
  await client.lavalink.init({ ...client.user });
  console.log("베베뮤직 Lavalink 연결 준비 완료");
});
