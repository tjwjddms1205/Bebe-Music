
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
  NoSubscriberBehavior
} = require('@discordjs/voice');

const play = require('play-dl');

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

client.once('ready', async () => {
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

async function playNext(guildId) {
  const queue = queues.get(guildId);

  if (!queue || queue.songs.length === 0) {
    if (queue) {
      queue.connection.destroy();
      queues.delete(guildId);
    }
    return;
  }

  const song = queue.songs.shift();

  try {
    const stream = await play.stream(song.url);

    const resource = createAudioResource(stream.stream, {
      inputType: stream.type
    });

    queue.player.play(resource);

    await queue.textChannel.send(
      `🎵 지금 재생 중: **${song.title}**`
    );

  } catch (error) {
    console.error('재생 오류:', error);

    await queue.textChannel.send(
      '노래 재생에 실패했어. 다른 링크로 시도해 줘.'
    );

    playNext(guildId);
  }
}

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName, guildId, guild } = interaction;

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

    try {
      let url;
      let title;

      if (play.yt_validate(query) === 'video') {
        url = query;
        const info = await play.video_basic_info(url);
        title = info.video_details.title;
      } else {
        const results = await play.search(query, {
          limit: 1
        });

        if (!results.length) {
          return interaction.editReply('검색 결과가 없어!');
        }

        url = results[0].url;
        title = results[0].title;
      }

      let queue = queues.get(guildId);

      if (!queue) {
        const connection = joinVoiceChannel({
          channelId: voiceChannel.id,
          guildId,
          adapterCreator: guild.voiceAdapterCreator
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
          playing: false
        };

        queues.set(guildId, queue);

        player.on(AudioPlayerStatus.Idle, () => {
          queue.playing = false;
          playNext(guildId);
        });

        player.on('error', error => {
          console.error('플레이어 오류:', error);
          queue.playing = false;
          playNext(guildId);
        });
      }

      queue.songs.push({ title, url });

      if (
        queue.player.state.status === AudioPlayerStatus.Idle &&
        !queue.playing
      ) {
        queue.playing = true;
        await interaction.editReply(
          `🎶 **${title}** 재생을 시작할게!`
        );
        playNext(guildId);
      } else {
        await interaction.editReply(
          `📀 대기열에 추가했어: **${title}**`
        );
      }

    } catch (error) {
      console.error(error);
      await interaction.editReply(
        '노래를 불러오지 못했어. 링크를 확인해 줘!'
      );
    }
  }

  if (commandName === '일시정지') {
    const queue = queues.get(guildId);

    if (!queue) {
      return interaction.reply('재생 중인 노래가 없어!');
    }

    queue.player.pause();
    interaction.reply('⏸️ 일시정지했어!');
  }

  if (commandName === '다시재생') {
    const queue = queues.get(guildId);

    if (!queue) {
      return interaction.reply('재생 중인 노래가 없어!');
    }

    queue.player.unpause();
    interaction.reply('▶️ 다시 재생할게!');
  }

  if (commandName === '스킵') {
    const queue = queues.get(guildId);

    if (!queue) {
      return interaction.reply('재생 중인 노래가 없어!');
    }

    queue.player.stop();
    interaction.reply('⏭️ 다음 노래로 넘어갈게!');
  }

  if (commandName === '대기열') {
    const queue = queues.get(guildId);

    if (!queue || queue.songs.length === 0) {
      return interaction.reply('대기 중인 노래가 없어!');
    }

    const list = queue.songs
      .map((song, i) => `${i + 1}. ${song.title}`)
      .join('\n');

    interaction.reply(`📀 **대기열**\n${list}`);
  }

  if (commandName === '정지') {
    const queue = queues.get(guildId);

    if (queue) {
      queue.songs = [];
      queue.player.stop();
      queue.connection.destroy();
      queues.delete(guildId);
    }

    interaction.reply('⏹️ 베베뮤직 퇴장 완료!');
  }
});

client.login(process.env.DISCORD_TOKEN);
