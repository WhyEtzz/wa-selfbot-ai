export default {
  name: 'interactive',
  desc: 'Kirim pesan WhatsApp interactive (interactiveMessage + nativeFlowMessage) ke chat pengirim',
  usage: 'interactive — tanpa argumen; ctx.args diabaikan, pesan dikirim ke chat tempat perintah dipakai',
  async run(ctx) {
    const sock = ctx.sock || ctx.socket || ctx.conn || ctx.client || ctx.baileys;
    const jid =
      ctx.jid ||
      ctx.chat ||
      ctx.from ||
      ctx.chatId ||
      (ctx.msg && ctx.msg.key && ctx.msg.key.remoteJid);

    if (!sock || typeof sock.sendMessage !== 'function') {
      await ctx.reply('Socket bot tidak tersedia.');
      return;
    }
    if (!jid) {
      await ctx.reply('Chat tujuan tidak diketahui.');
      return;
    }

    const message = {
      interactiveMessage: {
        body: {
          text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.'
        },
        footer: {
          text: 'Lorem ipsum #IPSUM'
        },
        nativeFlowMessage: {
          buttons: [
            {
              name: 'cta_url',
              buttonParamsJson: JSON.stringify({
                display_text: 'Lorem ipsum dolor',
                url: 'https://example.com/lorem?text=Lorem%20ipsum',
                merchant_url: 'https://example.com/lorem?text=Lorem%20ipsum'
              })
            },
            {
              name: 'quick_reply',
              buttonParamsJson: JSON.stringify({
                display_text: 'Consectetur adipiscing',
                id: '.lorem ipsum'
              })
            },
            {
              name: 'quick_reply',
              buttonParamsJson: JSON.stringify({
                display_text: 'Sed do eiusmod',
                id: '.lorem tempor'
              })
            }
          ],
          messageParamsJson: ''
        }
      }
    };

    try {
      await sock.sendMessage(jid, message);
      await ctx.reply('Pesan interactive terkirim.');
    } catch (e) {
      const err = String((e && e.message) || e || 'unknown error');
      try {
        await ctx.reply('Gagal mengirim pesan interactive: ' + err);
      } catch (_) {}
    }
  }
};