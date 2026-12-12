
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder
} = require('discord.js');

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior,
  entersState,
  VoiceConnectionStatus
} = require('@discordjs/voice');

const play = require('play-dl');
const yts = require('yt-search');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const queues = new Map();

const commands = [
  new SlashCommandBuilder()
    .setName('재생')
    .setDescription('노래를 재생합니다')
    .addStringOption(option =>
      option.setName('노래')
        .setDescription('노래 제목 또는 YouTube 링크')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('일시정지')
    .setDescription('노래를 일시정지합니다'),

  new SlashCommandBuilder()
    .setName('다시재생')
    .setDescription('노래를 다시 재생합니다'),

  new SlashCommandBuilder()
    .setName('스킵')
    .setDescription('다음 노래로 넘어갑니다'),

  new SlashCommandBuilder()
    .setName('대기열')
    .setDescription('대기 중인 노래를 확인합니다'),

  new SlashCommandBuilder()
    .setName('정지')
    .setDescription('노래를 멈추고 음성 채널에서 나갑니다')
].map(command => command.toJSON());

client.once('clientReady', async () => {
  console.log(`${client.user.tag} 온라인!`);

  const rest = new REST({ version: '10' })
    .setToken(process.env.DISCORD_TOKEN);

  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands }
    );

    console.log('음악 명령어 6개 등록 완료!');
  } catch (error) {
    console.error('명령어 등록 실패:', error);
  }
});

// 유튜브 검색
async function searchSong(query) {
  const isYouTubeUrl =
    /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\//i.test(query);

  if (isYouTubeUrl) {
    const videoId = query.match(
      /(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/
    )?.[1];

    if (!videoId) {
      throw new Error('올바른 YouTube 링크가 아닙니다.');
    }

    let title = 'YouTube 음악';

    try {
      const results = await yts(videoId);
      if (results.videos?.length > 0) {
        title = results.videos[0].title;
      }
    } catch (error) {
      console.log('영상 제목 조회 실패:', error.message);
    }

    return {
      title,
      url: `https://www.youtube.com/watch?v=${videoId}`
    };
  }

  console.log('유튜브 검색:', query);

  const results = await yts(query);

  if (!results.videos?.length) {
    throw new Error('검색 결과가 없습니다.');
  }

  return {
    title: results.videos[0].title,
    url: results.videos[0].url
  };
}

// 다음 곡 재생
async function playNext(guildId) {
  const queue = queues.get(guildId);

  if (!queue || queue.processing) return;

  if (queue.songs.length === 0) {
    queue.playing = false;
    queue.processing = false;

    queue.textChannel.send(
      '🎵 대기열이 끝났어! 베베뮤직이 퇴장할게.'
    ).catch(() => {});

    queue.connection.destroy();
    queues.delete(guildId);
    return;
  }

  const song = queue.songs.shift();

  queue.processing = true;

  try {
    console.log('재생 시도:', song.title);

    const stream = await play.stream(song.url);

    const resource = createAudioResource(stream.stream, {
      inputType: stream.type
    });

    queue.processing = false;
    queue.playing = true;

    queue.player.play(resource);

    await queue.textChannel.send(
      `🎵 지금 재생 중: **${song.title}**`
    );

    console.log('재생 성공:', song.title);

  } catch (error) {
    console.error('재생 오류:', error);

    queue.processing = false;
    queue.playing = false;

    await queue.textChannel.send(
      `❌ **${song.title}** 재생 실패! 다음 곡으로 넘어갈게.`
    ).catch(() => {});

    setImmediate(() => playNext(guildId));
  }
}

// 명령어 처리
client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName, guildId, guild } = interaction;

  try {

    // 재생
    if (commandName === '재생') {
      const query = interaction.options.getString('노래');
      const voiceChannel = interaction.member.voice.channel;

      if (!voiceChannel) {
        return interaction.reply({
          content: '먼저 음성 채널에 들어가 줘!',
          ephemeral: true
        });
      }

      await interaction.deferReply();

      const song = await searchSong(query);

      let queue = queues.get(guildId);

      if (!queue) {
        const connection = joinVoiceChannel({
          channelId: voiceChannel.id,
          guildId,
          adapterCreator: guild.voiceAdapterCreator,
          selfDeaf: true
        });

        const player = createAudioPlayer({
          behaviors: {
            noSubscriber: NoSubscriberBehavior.Pause
          }
        });

        connection.subscribe(player);

        queue = {
          connection,
          player,
          songs: [],
          textChannel: interaction.channel,
          playing: false,
          processing: false
        };

        queues.set(guildId, queue);

        // 음성 연결 상태 확인
        connection.on('stateChange', (oldState, newState) => {
          console.log(
            `[음성 상태 변경] ${oldState.status} → ${newState.status}`
          );
        });

        connection.on('error', error => {
          console.error('음성 연결 오류:', error);
        });

        player.on(AudioPlayerStatus.Idle, () => {
          console.log('플레이어 대기 상태');

          if (!queues.has(guildId)) return;

          if (queue.processing) return;

          queue.playing = false;
          playNext(guildId);
        });

        player.on('error', error => {
          console.error('플레이어 오류:', error);

          if (!queues.has(guildId)) return;

          queue.playing = false;
          queue.processing = false;

          playNext(guildId);
        });

        // 음성 연결 대기 및 원본 오류 출력
        try {
          console.log('음성 연결 대기 시작');
          console.log('현재 연결 상태:', connection.state.status);

          await entersState(
            connection,
            VoiceConnectionStatus.Ready,
            20_000
          );

          console.log('음성 연결 성공!');

        } catch (error) {
          console.error('음성 연결 원본 오류:', error);
          console.error('현재 음성 상태:', connection.state.status);

          queues.delete(guildId);
          connection.destroy();

          throw new Error(
            `음성 연결 실패: ${error.message || error}`
          );
        }
      }

      queue.songs.push(song);

      if (
        !queue.playing &&
        !queue.processing &&
        queue.player.state.status === AudioPlayerStatus.Idle
      ) {
        await interaction.editReply(
          `🎶 **${song.title}** 재생을 준비할게!`
        );

        playNext(guildId);

      } else {
        await interaction.editReply(
          `📀 대기열에 추가했어: **${song.title}**`
        );
      }
    }

    // 일시정지
    else if (commandName === '일시정지') {
      const queue = queues.get(guildId);

      if (!queue) {
        return interaction.reply('재생 중인 노래가 없어!');
      }

      queue.player.pause();
      interaction.reply('⏸️ 일시정지했어!');
    }

    // 다시재생
    else if (commandName === '다시재생') {
      const queue = queues.get(guildId);

      if (!queue) {
        return interaction.reply('재생 중인 노래가 없어!');
      }

      queue.player.unpause();
      interaction.reply('▶️ 다시 재생할게!');
    }

    // 스킵
    else if (commandName === '스킵') {
      const queue = queues.get(guildId);

      if (!queue) {
        return interaction.reply('재생 중인 노래가 없어!');
      }

      if (queue.player.state.status === AudioPlayerStatus.Idle) {
        return interaction.reply('현재 재생 중인 노래가 없어!');
      }

      queue.player.stop();
      interaction.reply('⏭️ 다음 노래로 넘어갈게!');
    }

    // 대기열
    else if (commandName === '대기열') {
      const queue = queues.get(guildId);

      if (!queue || queue.songs.length === 0) {
        return interaction.reply('대기 중인 노래가 없어!');
      }

      const list = queue.songs
        .map((song, i) => `${i + 1}. ${song.title}`)
        .join('\n');

      interaction.reply(`📀 **대기열**\n${list}`);
    }

    // 정지
    else if (commandName === '정지') {
      const queue = queues.get(guildId);

      if (queue) {
        queues.delete(guildId);
        queue.songs = [];
        queue.player.stop();
        queue.connection.destroy();
      }

      interaction.reply('⏹️ 베베뮤직 퇴장 완료!');
    }

  } catch (error) {
    console.error('명령어 처리 오류:', error);

    const message = '❌ 명령어 처리 중 오류가 발생했어. 콘솔 로그를 확인해 줘!';

    if (interaction.deferred) {
      await interaction.editReply(message).catch(() => {});
    } else if (!interaction.replied) {
      await interaction.reply({
        content: message,
        ephemeral: true
      }).catch(() => {});
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
