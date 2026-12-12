
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder
} = require('discord.js');

require('dotenv').config();

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// 서버별 대기열
const queues = new Map();

// 명령어 6개
const commands = [
  new SlashCommandBuilder()
    .setName('재생')
    .setDescription('유튜브에서 노래를 검색합니다')
    .addStringOption(option =>
      option.setName('노래')
        .setDescription('노래 제목 또는 가수')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('일시정지')
    .setDescription('유튜브 재생 일시정지 안내'),

  new SlashCommandBuilder()
    .setName('다시재생')
    .setDescription('유튜브 링크 다시 확인'),

  new SlashCommandBuilder()
    .setName('스킵')
    .setDescription('대기열 첫 번째 노래를 넘깁니다'),

  new SlashCommandBuilder()
    .setName('대기열')
    .setDescription('베베뮤직 대기열을 확인합니다'),

  new SlashCommandBuilder()
    .setName('정지')
    .setDescription('대기열을 모두 삭제합니다')
].map(command => command.toJSON());

// 유튜브 공식 API 검색
async function searchYouTube(query) {
  const apiKey = process.env.YOUTUBE_API_KEY;

  if (!apiKey) {
    throw new Error('YOUTUBE_API_KEY가 설정되지 않았습니다.');
  }

  const params = new URLSearchParams({
    part: 'snippet',
    q: query,
    type: 'video',
    maxResults: '5',
    regionCode: 'KR',
    relevanceLanguage: 'ko',
    key: apiKey
  });

  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/search?${params}`
  );

  const data = await response.json();

  if (!response.ok) {
    console.error('YouTube API 오류:', data);

    const reason = data.error?.errors?.[0]?.reason;

    if (reason === 'quotaExceeded') {
      throw new Error('오늘 유튜브 검색 사용량을 초과했습니다.');
    }

    if (reason === 'keyInvalid') {
      throw new Error('유튜브 API 키가 올바르지 않습니다.');
    }

    throw new Error(
      data.error?.message || '유튜브 검색에 실패했습니다.'
    );
  }

  return (data.items || []).map(item => ({
    id: item.id.videoId,
    title: item.snippet.title,
    channel: item.snippet.channelTitle,
    thumbnail: item.snippet.thumbnails?.medium?.url,
    url: `https://www.youtube.com/watch?v=${item.id.videoId}`
  }));
}

// 봇 시작
client.once('ready', async () => {
  console.log(`${client.user.tag} 온라인!`);

  const rest = new REST({ version: '10' })
    .setToken(process.env.DISCORD_TOKEN);

  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands }
    );

    console.log('베베뮤직 명령어 6개 등록 완료!');
    console.log('유튜브 검색 시스템 준비 완료!');
  } catch (error) {
    console.error('명령어 등록 오류:', error);
  }
});

// 명령어 처리
client.on('interactionCreate', async interaction => {

  // 검색 결과 선택 메뉴
  if (interaction.isStringSelectMenu()) {
    if (!interaction.customId.startsWith('bebe_select_')) return;

    const ownerId = interaction.customId.replace('bebe_select_', '');

    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: '이 검색 메뉴는 명령어를 실행한 사람만 사용할 수 있어!',
        ephemeral: true
      });
    }

    const selectedIndex = Number(interaction.values[0]);
    const results = interaction.message.embeds[0];

    // 검색 결과는 별도 임시 저장소에서 가져옴
    const saved = searchSessions.get(interaction.customId);

    if (!saved || !saved[selectedIndex]) {
      return interaction.reply({
        content: '검색 결과가 만료됐어. 다시 검색해 줘!',
        ephemeral: true
      });
    }

    const song = saved[selectedIndex];

    if (!queues.has(interaction.guildId)) {
      queues.set(interaction.guildId, []);
    }

    const queue = queues.get(interaction.guildId);
    queue.push(song);

    await interaction.update({
      content: `🎵 대기열에 추가했어!\n**${song.title}**\n${song.url}`,
      embeds: [],
      components: []
    });

    console.log('대기열 추가:', song.title);
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  const { commandName, guildId } = interaction;

  // 노래 검색
  if (commandName === '재생') {
    const query = interaction.options.getString('노래');

    await interaction.deferReply();

    try {
      const results = await searchYouTube(query);

      if (results.length === 0) {
        return interaction.editReply('🔎 검색 결과가 없어!');
      }

      const embed = new EmbedBuilder()
        .setColor(0xFF0033)
        .setTitle('🎵 Bebe Music - YouTube 검색 결과')
        .setDescription(
          results.map((song, i) =>
            `**${i + 1}. ${song.title}**\n` +
            `채널: ${song.channel}\n` +
            `[▶ 유튜브에서 보기](${song.url})`
          ).join('\n\n')
        )
        .setFooter({
          text: '원하는 노래를 아래 메뉴에서 선택해 줘!'
        });

      const menu = new StringSelectMenuBuilder()
        .setCustomId(`bebe_select_${interaction.user.id}`)
        .setPlaceholder('재생 목록에 추가할 노래 선택')
        .addOptions(
          results.map((song, i) => ({
            label: song.title.substring(0, 100),
            description: song.channel.substring(0, 100),
            value: String(i)
          }))
        );

      const row = new ActionRowBuilder()
        .addComponents(menu);

      searchSessions.set(
        `bebe_select_${interaction.user.id}`,
        results
      );

      await interaction.editReply({
        embeds: [embed],
        components: [row]
      });

    } catch (error) {
      console.error('검색 오류:', error);

      await interaction.editReply(
        `❌ ${error.message}`
      );
    }
  }

  // 대기열 확인
  if (commandName === '대기열') {
    const queue = queues.get(guildId) || [];

    if (queue.length === 0) {
      return interaction.reply('📀 대기 중인 노래가 없어!');
    }

    const list = queue.slice(0, 20)
      .map((song, i) =>
        `${i + 1}. [${song.title}](${song.url})`
      )
      .join('\n');

    return interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xFF0033)
          .setTitle('📀 Bebe Music 대기열')
          .setDescription(list)
          .setFooter({
            text: `총 ${queue.length}곡`
          })
      ]
    });
  }

  // 다음 곡으로 넘기기
  if (commandName === '스킵') {
    const queue = queues.get(guildId);

    if (!queue || queue.length === 0) {
      return interaction.reply('대기열이 비어 있어!');
    }

    const skipped = queue.shift();

    return interaction.reply(
      `⏭️ 대기열에서 제거했어!\n**${skipped.title}**`
    );
  }

  // 전체 대기열 삭제
  if (commandName === '정지') {
    queues.set(guildId, []);

    return interaction.reply(
      '⏹️ 베베뮤직 대기열을 모두 비웠어!'
    );
  }

  // 외부 유튜브 플레이어 안내
  if (commandName === '일시정지') {
    return interaction.reply(
      '⏸️ 유튜브 링크를 열어 재생 중이라면 유튜브 플레이어에서 직접 일시정지해 줘!'
    );
  }

  if (commandName === '다시재생') {
    const queue = queues.get(guildId) || [];

    if (queue.length === 0) {
      return interaction.reply('대기열이 비어 있어!');
    }

    return interaction.reply(
      `▶️ 유튜브에서 다시 열어 줘!\n${queue[0].url}`
    );
  }
});

// 검색 결과 임시 저장소
const searchSessions = new Map();

// 로그인
client.login(process.env.DISCORD_TOKEN);
