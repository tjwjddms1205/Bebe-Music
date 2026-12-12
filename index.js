
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  Events
} = require("discord.js");

const { LavalinkManager } = require("lavalink-client");

// ------------------------------
// 디스코드 봇 설정
// ------------------------------

if (!process.env.DISCORD_TOKEN) {
  throw new Error("DISCORD_TOKEN 환경변수가 없습니다.");
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

// ------------------------------
// Lavalink 설정
// ------------------------------

client.lavalink = new LavalinkManager({
  nodes: [
    {
      id: "bebe-free",
      host: process.env.LAVALINK_HOST,
      port: Number(process.env.LAVALINK_PORT),
      authorization: process.env.LAVALINK_PASSWORD,
      secure: process.env.LAVALINK_SECURE === "true"
    }
  ],

  sendToShard: (guildId, payload) => {
    const guild = client.guilds.cache.get(guildId);
    if (guild) {
      guild.shard.send(payload);
    }
  },

  autoSkip: true,

  client: {
    id: "0",
    username: "Bebe Music"
  },

  playerOptions: {
    defaultSearchPlatform: "ytsearch",
    volumeDecrementer: 1,

    onDisconnect: {
      autoReconnect: true,
      destroyPlayer: false
    },

    onEmptyQueue: {
      destroyAfterMs: 30000
    },

    useUnresolvedData: true
  },

  queueOptions: {
    maxPreviousTracks: 10
  }
});

// Discord 음성 이벤트 전달
client.on("raw", data => {
  client.lavalink.sendRawData(data);
});

// ------------------------------
// 슬래시 명령어
// ------------------------------

const commands = [
  new SlashCommandBuilder()
    .setName("재생")
    .setDescription("노래를 검색하고 재생합니다.")
    .addStringOption(option =>
      option
        .setName("노래")
        .setDescription("노래 제목 또는 링크")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("일시정지")
    .setDescription("음악을 일시정지합니다."),

  new SlashCommandBuilder()
    .setName("다시재생")
    .setDescription("일시정지한 음악을 다시 재생합니다."),

  new SlashCommandBuilder()
    .setName("스킵")
    .setDescription("현재 노래를 건너뜁니다."),

  new SlashCommandBuilder()
    .setName("대기열")
    .setDescription("재생 대기열을 확인합니다."),

  new SlashCommandBuilder()
    .setName("정지")
    .setDescription("음악을 정지하고 음성 채널에서 나갑니다.")
].map(command => command.toJSON());

// ------------------------------
// Lavalink 연결 상태
// ------------------------------

client.lavalink.nodeManager.on("connect", node => {
  console.log(`[Lavalink] ${node.id} 연결 성공`);
});

client.lavalink.nodeManager.on("error", (node, error) => {
  console.error("[Lavalink 오류]", error);
});

client.lavalink.nodeManager.on("disconnect", (node, reason) => {
  console.log("[Lavalink 연결 종료]", reason);
});

// ------------------------------
// 음악 재생 이벤트
// ------------------------------

client.lavalink.on("trackStart", (player, track) => {
  const channel = client.channels.cache.get(player.textChannelId);

  if (channel) {
    channel.send(`🎵 지금 재생 중: **${track.info.title}**`)
      .catch(console.error);
  }

  console.log("재생 시작:", track.info.title);
});

client.lavalink.on("trackError", (player, track, payload) => {
  console.error("[곡 재생 오류]", payload);
});

client.lavalink.on("trackStuck", (player, track, payload) => {
  console.error("[곡 재생 중단]", payload);
});

client.lavalink.on("queueEnd", player => {
  const channel = client.channels.cache.get(player.textChannelId);

  if (channel) {
    channel.send("대기열의 모든 곡을 재생했어요.");
  }
});

// ------------------------------
// 봇 준비 완료
// ------------------------------

client.once(Events.ClientReady, async () => {
  console.log(`${client.user.tag} 온라인!`);

  try {
    await client.lavalink.init({
      id: client.user.id,
      username: client.user.username
    });

    console.log("Lavalink 초기화 완료");
  } catch (error) {
    console.error("Lavalink 초기화 실패:", error);
  }

  try {
    const rest = new REST({ version: "10" })
      .setToken(process.env.DISCORD_TOKEN);

    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands }
    );

    console.log("베베뮤직 명령어 6개 등록 완료!");
  } catch (error) {
    console.error("명령어 등록 실패:", error);
  }
});

// ------------------------------
// 명령어 실행
// ------------------------------

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;

  try {
    const command = interaction.commandName;
    const guild = interaction.guild;

    if (!guild) {
      return interaction.reply({
        content: "서버 안에서만 사용할 수 있어요.",
        ephemeral: true
      });
    }

    // 서버 멤버 정보 가져오기
    const member = await guild.members.fetch(interaction.user.id);
    const voiceChannel = member.voice.channel;

    // --------------------------
    // 재생
    // --------------------------

    if (command === "재생") {
      await interaction.deferReply();

      if (!voiceChannel) {
        return interaction.editReply(
          "먼저 음성 채널에 들어가 주세요."
        );
      }

      if (!client.lavalink.useable) {
        return interaction.editReply(
          "음악 서버에 연결되지 않았어요. 잠시 후 다시 시도해 주세요."
        );
      }

      const query = interaction.options.getString("노래");

      let player = client.lavalink.getPlayer(guild.id);

      if (player && player.voiceChannelId !== voiceChannel.id) {
        return interaction.editReply(
          "봇이 이미 다른 음성 채널에서 음악을 재생 중이에요."
        );
      }

      if (!player) {
        player = client.lavalink.createPlayer({
          guildId: guild.id,
          voiceChannelId: voiceChannel.id,
          textChannelId: interaction.channelId,
          selfDeaf: true,
          selfMute: false,
          volume: 100
        });
      }

      await player.connect();

      const result = await player.search(
        { query: `ytsearch:${query}` },
        interaction.user
      );

      if (!result || !result.tracks || result.tracks.length === 0) {
        return interaction.editReply(
          "검색 결과가 없어요. 다른 곡 제목으로 검색해 주세요."
        );
      }

      const track = result.tracks[0];

      await player.queue.add(track);

      if (!player.playing) {
        await player.play();
      }

      return interaction.editReply(
        `🎶 **${track.info.title}**\n대기열에 추가했어요.`
      );
    }

    // 나머지 명령어는 음성 채널 확인
    const player = client.lavalink.getPlayer(guild.id);

    if (command !== "정지") {
      if (!voiceChannel) {
        return interaction.reply({
          content: "먼저 음성 채널에 들어가 주세요.",
          ephemeral: true
        });
      }

      if (!player) {
        return interaction.reply({
          content: "현재 재생 중인 음악이 없어요.",
          ephemeral: true
        });
      }

      if (player.voiceChannelId !== voiceChannel.id) {
        return interaction.reply({
          content: "봇과 같은 음성 채널에 있어야 해요.",
          ephemeral: true
        });
      }
    }

    // --------------------------
    // 일시정지
    // --------------------------

    if (command === "일시정지") {
      await player.pause();

      return interaction.reply("⏸️ 음악을 일시정지했어요.");
    }

    // --------------------------
    // 다시 재생
    // --------------------------

    if (command === "다시재생") {
      await player.resume();

      return interaction.reply("▶️ 음악을 다시 재생할게요.");
    }

    // --------------------------
    // 스킵
    // --------------------------

    if (command === "스킵") {
      if (!player.queue.current) {
        return interaction.reply({
          content: "현재 재생 중인 곡이 없어요.",
          ephemeral: true
        });
      }

      await player.skip();

      return interaction.reply("⏭️ 다음 곡으로 넘어갈게요.");
    }

    // --------------------------
    // 대기열
    // --------------------------

    if (command === "대기열") {
      const current = player.queue.current;
      const tracks = player.queue.tracks || [];

      if (!current && tracks.length === 0) {
        return interaction.reply("대기열이 비어 있어요.");
      }

      let message = "🎵 **현재 재생 중**\n";

      if (current) {
        message += `1. ${current.info.title}\n`;
      }

      if (tracks.length > 0) {
        message += "\n**대기 중인 곡**\n";

        tracks.slice(0, 10).forEach((track, index) => {
          message += `${index + 1}. ${track.info.title}\n`;
        });

        if (tracks.length > 10) {
          message += `\n외 ${tracks.length - 10}곡`;
        }
      }

      return interaction.reply(message);
    }

    // --------------------------
    // 정지
    // --------------------------

    if (command === "정지") {
      if (!player) {
        return interaction.reply({
          content: "현재 재생 중인 음악이 없어요.",
          ephemeral: true
        });
      }

      await player.destroy();

      return interaction.reply(
        "⏹️ 음악을 정지하고 음성 채널에서 나왔어요."
      );
    }

  } catch (error) {
    console.error("명령어 처리 오류:", error);

    const message = "명령어 실행 중 오류가 발생했어요.";

    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(message).catch(() => {});
    } else {
      await interaction.reply({
        content: message,
        ephemeral: true
      }).catch(() => {});
    }
  }
});

// ------------------------------
// 봇 로그인
// ------------------------------

client.login(process.env.DISCORD_TOKEN);
