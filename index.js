
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder } = require('discord.js');
const { joinVoiceChannel, getVoiceConnection } = require('@discordjs/voice');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const commands = [
  new SlashCommandBuilder().setName('들어와').setDescription('음성 채널에 입장합니다'),
  new SlashCommandBuilder().setName('나가').setDescription('음성 채널에서 퇴장합니다'),
  new SlashCommandBuilder().setName('정지').setDescription('음악을 정지하고 퇴장합니다')
].map(command => command.toJSON());

client.once('ready', async () => {
  console.log(`${client.user.tag} 온라인!`);

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands }
    );
    console.log('명령어 등록 완료!');
  } catch (error) {
    console.error(error);
  }
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName, guildId, guild } = interaction;

  if (commandName === '들어와') {
    const channel = interaction.member.voice.channel;
    if (!channel) {
      return interaction.reply({ content: '먼저 음성 채널에 들어가 줘!', ephemeral: true });
    }

    joinVoiceChannel({
      channelId: channel.id,
      guildId,
      adapterCreator: guild.voiceAdapterCreator
    });

    return interaction.reply('베베뮤직 입장 완료!');
  }

  if (commandName === '나가' || commandName === '정지') {
    const connection = getVoiceConnection(guildId);
    if (connection) connection.destroy();
    return interaction.reply('베베뮤직 퇴장 완료!');
  }
});

client.login(process.env.DISCORD_TOKEN);
